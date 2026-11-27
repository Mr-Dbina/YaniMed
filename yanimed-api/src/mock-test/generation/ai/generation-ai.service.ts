import { Inject, Injectable, Optional } from '@nestjs/common';
import type { AiCallPurpose } from '@prisma/client';
import {
  EmbeddingService,
  EMBEDDING_MODEL,
} from '../../../embeddings/embedding.service.js';
import { resolveOmniRouteModels } from '../../../config/env.validation.js';
import {
  AI_CALL_RETRIES,
  AI_CALL_TIMEOUT_MS,
  AI_CALLS_PER_JOB,
  AI_DAILY_BUDGET,
  AI_RETRY_BACKOFF_MS,
} from '../generation.constants.js';
import { GenerationError } from '../generation.errors.js';
import { GenerationJobRepository } from '../generation-job.repository.js';
import { AiCallLogRepository, manilaDayStart } from './ai-call-log.repository.js';
import { CircuitBreaker } from './circuit-breaker.js';
import type { WorkerLogger } from '../worker/worker.types.js';

export const GENERATION_AI_OPTIONS = 'GENERATION_AI_OPTIONS';

const MAX_ATTEMPTS = AI_CALL_RETRIES + 1;
const MAX_JITTER_MS = 250;
const MAX_RETRY_AFTER_MS = 120_000;
const MAX_UPSTREAM_ERROR_CHARS = 200;

/** Provider errors can echo prompts or credentials: keep only a short, clean line. */
function sanitizeUpstreamError(value: unknown): string | undefined {
  const raw =
    value instanceof Error
      ? value.message
      : typeof value === 'string'
        ? value
        : undefined;
  if (raw === undefined || raw.trim() === '') return undefined;
  return raw
    .replace(/[\x00-\x1F\x7F-\x9F]/g, ' ')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/(api[-_]?key|token)\s*[=:]\s*\S+/gi, '$1=[redacted]')
    .slice(0, MAX_UPSTREAM_ERROR_CHARS);
}

async function upstreamErrorMessage(
  response: AiHttpResponse,
): Promise<string | undefined> {
  try {
    const body = await response.text();
    if (body.trim() === '') return undefined;
    try {
      const parsed = JSON.parse(body) as {
        error?: { message?: unknown };
        message?: unknown;
      };
      const message = parsed?.error?.message ?? parsed?.message;
      if (typeof message === 'string') return sanitizeUpstreamError(message);
    } catch {
      // Non-JSON error bodies are still useful as a short, sanitized line.
    }
    return sanitizeUpstreamError(body);
  } catch {
    return undefined;
  }
}

export type GenerationAiPurpose = Extract<
  AiCallPurpose,
  'PLAN' | 'DRAFT' | 'VERIFY'
>;

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompleteInput {
  purpose: GenerationAiPurpose;
  jobId: string;
  subjectId?: string;
  messages: readonly AiMessage[];
  temperature?: number;
  jsonMode?: boolean;
  signal?: AbortSignal;
}

export interface CompleteResult {
  text: string;
  model: string;
  tokensIn: number | null;
  tokensOut: number | null;
  latencyMs: number;
}

export interface EmbedInput {
  jobId: string;
  text: string;
}

export interface AiHttpResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}

export type AiFetch = (
  url: string,
  init: RequestInit,
) => Promise<AiHttpResponse>;

export interface GenerationAiConfig {
  baseUrl: string;
  apiKey: string;
  drafterModel: string;
  verifierModel: string | null;
}

export interface GenerationAiOptions {
  /** Overrides the env-derived config. Tests use this. */
  config?: GenerationAiConfig;
  fetchImpl?: AiFetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  breaker?: CircuitBreaker;
  /** Test hook; production uses AI_CALL_TIMEOUT_MS. */
  timeoutMs?: number;
  logger?: WorkerLogger;
}

export function readGenerationAiConfig(
  env: NodeJS.ProcessEnv = process.env,
): GenerationAiConfig {
  const models = resolveOmniRouteModels(env);
  return {
    baseUrl: (env.OMNIROUTE_BASE_URL ?? '')
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/v1$/, ''),
    apiKey: env.OMNIROUTE_API_KEY ?? '',
    drafterModel: models.drafter,
    verifierModel: models.verifier,
  };
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

/** Retry-After is either delta-seconds or an HTTP date. */
function parseRetryAfter(
  value: string | null,
  now: number,
): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }
  const date = Date.parse(value);
  if (!Number.isNaN(date)) {
    return Math.min(Math.max(0, date - now), MAX_RETRY_AFTER_MS);
  }
  return null;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error('Generation AI call aborted.');
  error.name = 'AbortError';
  return error;
}

/**
 * Single gateway for every M5 generation call. Owns the budgets, retries,
 * breaker, verifier model and the AiCallLog rows; callers only see text or a
 * stable GenerationError code.
 */
@Injectable()
export class GenerationAiService {
  private readonly config: GenerationAiConfig;
  private readonly fetchImpl: AiFetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly timeoutMs: number;
  private readonly breaker: CircuitBreaker;
  private readonly logger?: WorkerLogger;

  constructor(
    private readonly jobRepository: GenerationJobRepository,
    private readonly callLogs: AiCallLogRepository,
    @Optional() private readonly embeddings?: EmbeddingService,
    @Optional()
    @Inject(GENERATION_AI_OPTIONS)
    options: GenerationAiOptions = {},
  ) {
    this.config = options.config ?? readGenerationAiConfig();
    this.fetchImpl =
      options.fetchImpl ??
      ((url, init) => fetch(url, init) as unknown as Promise<AiHttpResponse>);
    this.now = options.now ?? (() => Date.now());
    this.sleep =
      options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
    this.timeoutMs = options.timeoutMs ?? AI_CALL_TIMEOUT_MS;
    this.breaker =
      options.breaker ?? new CircuitBreaker(this.now);
    this.logger = options.logger;
  }

  /**
   * VERIFY must never fall back to the drafter model: that would let the
   * generator grade its own work.
   */
  assertReady(): void {
    if (
      !this.config.verifierModel ||
      this.config.verifierModel === this.config.drafterModel
    ) {
      throw new GenerationError('GENERATION_VERIFIER_NOT_CONFIGURED');
    }
  }

  async complete(input: CompleteInput): Promise<CompleteResult> {
    if (input.signal?.aborted) throw abortReason(input.signal);

    const model =
      input.purpose === 'VERIFY'
        ? this.resolveVerifier()
        : this.config.drafterModel;
    if (!this.config.baseUrl || !this.config.apiKey || !model) {
      this.logger?.warn('generation.ai.provider_unavailable', {
        stage: 'complete',
        model,
        provider: model ?? 'none',
        jobId: input.jobId,
        reason: 'MISSING_CONFIG',
        errorMessage: 'missing gateway URL, API key or model',
        attempt: 0,
      });
      throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
        jobId: input.jobId,
      });
    }

    const url = `${this.config.baseUrl}/v1/chat/completions`;
    const body = JSON.stringify({
      model,
      messages: input.messages,
      temperature: input.temperature ?? 0,
      stream: false,
      ...(input.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    });

    let lastError: string | undefined;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      if (input.signal?.aborted) throw abortReason(input.signal);

      const gate = this.breaker.gate();
      if (!gate.allowed) {
        this.logger?.warn('generation.ai.provider_unavailable', {
          stage: 'complete',
          model,
          provider: model,
          jobId: input.jobId,
          reason: 'CIRCUIT_BREAKER_OPEN',
          errorMessage: 'circuit breaker open',
          attempt: attempt + 1,
        });
        throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
          jobId: input.jobId,
          details: { breakerOpen: 1 },
        });
      }
      await this.reserveBudget(input.jobId, gate);

      const startedAt = this.now();
      const timed = this.withTimeout(input.signal);
      let response: AiHttpResponse;
      try {
        response = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`,
          },
          body,
          signal: timed.signal,
        });
      } catch (error) {
        timed.clear();
        const latencyMs = this.now() - startedAt;
        if (input.signal?.aborted) {
          await this.log(input.jobId, input.purpose, model, null, null, latencyMs, 'ABORTED', 'ABORTED');
          throw abortReason(input.signal);
        }
        const timedOut = timed.timedOut();
        lastError = sanitizeUpstreamError(error);
        const errorCode = timedOut ? 'TIMEOUT' : 'NETWORK_ERROR';
        await this.log(input.jobId, input.purpose, model, null, null, latencyMs, errorCode, errorCode);
        this.breaker.recordFailure();
        if (attempt === MAX_ATTEMPTS - 1) {
          const code = timedOut ? 'GENERATION_AI_TIMEOUT' : 'GENERATION_PROVIDER_UNAVAILABLE';
          this.logger?.warn('generation.ai.provider_unavailable', {
            stage: 'complete',
            model,
            provider: model,
            jobId: input.jobId,
            reason: timedOut ? 'TIMEOUT' : 'NETWORK_ERROR',
            errorMessage: sanitizeUpstreamError(error),
            attempt: attempt + 1,
          });
          throw new GenerationError(code, {
            jobId: input.jobId,
            details: { attempts: attempt + 1 },
          });
        }
        await this.sleep(this.backoff(attempt));
        continue;
      }
      timed.clear();
      const latencyMs = this.now() - startedAt;

      if (!response.ok) {
        const errorCode = `HTTP_${response.status}`;
        const errorMessage = await upstreamErrorMessage(response);
        lastError = errorMessage;
        await this.log(
          input.jobId,
          input.purpose,
          model,
          null,
          null,
          latencyMs,
          response.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR',
          errorCode,
        );
        this.breaker.recordFailure();

        if (!isRetryableStatus(response.status) || attempt === MAX_ATTEMPTS - 1) {
          this.logger?.warn('generation.ai.provider_unavailable', {
            stage: 'complete',
            model,
            provider: model,
            jobId: input.jobId,
            reason: 'HTTP_ERROR',
            statusCode: response.status,
            errorMessage,
            attempt: attempt + 1,
          });
          throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
            jobId: input.jobId,
            details: { status: response.status },
          });
        }
        const retryAfter = parseRetryAfter(
          response.headers.get('retry-after'),
          this.now(),
        );
        await this.sleep(retryAfter ?? this.backoff(attempt));
        continue;
      }

      let payload: {
        model?: unknown;
        choices?: Array<{ message?: { content?: unknown } }>;
        usage?: {
          prompt_tokens?: unknown;
          completion_tokens?: unknown;
        };
      };
      let text: unknown;
      let responseError: string | undefined;
      try {
        payload = (await response.json()) as typeof payload;
        text = payload.choices?.[0]?.message?.content;
      } catch (error) {
        payload = {};
        text = undefined;
        responseError = sanitizeUpstreamError(error);
      }
      if (typeof text !== 'string' || text.trim().length === 0) {
        await this.log(
          input.jobId,
          input.purpose,
          model,
          null,
          null,
          latencyMs,
          'INVALID_RESPONSE',
          'INVALID_RESPONSE',
        );
        this.breaker.recordFailure();
        this.logger?.warn('generation.ai.provider_unavailable', {
          stage: 'complete',
          model,
          provider: model,
          jobId: input.jobId,
          reason: 'INVALID_RESPONSE',
          errorMessage: responseError ?? 'empty or non-string response content',
          attempt: attempt + 1,
        });
        throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
          jobId: input.jobId,
        });
      }

      const tokensIn = tokenCount(payload.usage?.prompt_tokens);
      const tokensOut = tokenCount(payload.usage?.completion_tokens);
      await this.log(
        input.jobId,
        input.purpose,
        model,
        tokensIn,
        tokensOut,
        latencyMs,
        'SUCCESS',
        null,
      );
      this.breaker.recordSuccess();

      return {
        text,
        model:
          typeof payload.model === 'string' && payload.model.length > 0
            ? payload.model
            : model,
        tokensIn,
        tokensOut,
        latencyMs,
      };
    }

    this.logger?.warn('generation.ai.provider_unavailable', {
      stage: 'complete',
      model,
      provider: model,
      jobId: input.jobId,
      reason: 'MAX_ATTEMPTS_EXHAUSTED',
      errorMessage: lastError ?? 'all retry attempts exhausted',
      attempt: MAX_ATTEMPTS,
    });
    throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
      jobId: input.jobId,
      details: { attempts: MAX_ATTEMPTS },
    });
  }

  async embed(input: EmbedInput): Promise<number[]> {
    if (!this.embeddings) {
      this.logger?.warn('generation.ai.provider_unavailable', {
        stage: 'embed',
        model: EMBEDDING_MODEL,
        provider: EMBEDDING_MODEL,
        jobId: input.jobId,
        reason: 'NO_EMBEDDING_SERVICE',
        errorMessage: 'no embedding service configured',
        attempt: 0,
      });
      throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
        jobId: input.jobId,
      });
    }

    const gate = this.breaker.gate();
    if (!gate.allowed) {
      this.logger?.warn('generation.ai.provider_unavailable', {
        stage: 'embed',
        model: EMBEDDING_MODEL,
        provider: EMBEDDING_MODEL,
        jobId: input.jobId,
        reason: 'CIRCUIT_BREAKER_OPEN',
        errorMessage: 'circuit breaker open',
        attempt: 0,
      });
      throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
        jobId: input.jobId,
        details: { breakerOpen: 1 },
      });
    }
    await this.reserveBudget(input.jobId, gate);

    const startedAt = this.now();
    try {
      const vector = await this.embeddings.embedText(input.text);
      const latencyMs = this.now() - startedAt;
      await this.log(
        input.jobId,
        'EMBED',
        EMBEDDING_MODEL,
        null,
        null,
        latencyMs,
        'SUCCESS',
        null,
      );
      this.breaker.recordSuccess();
      return vector;
    } catch (error) {
      const latencyMs = this.now() - startedAt;
      await this.log(
        input.jobId,
        'EMBED',
        EMBEDDING_MODEL,
        null,
        null,
        latencyMs,
        'ERROR',
        'EMBEDDING_FAILED',
      );
      this.breaker.recordFailure();
      this.logger?.warn('generation.ai.provider_unavailable', {
        stage: 'embed',
        model: EMBEDDING_MODEL,
        provider: EMBEDDING_MODEL,
        jobId: input.jobId,
        reason: 'EMBEDDING_FAILED',
        errorMessage: sanitizeUpstreamError(error),
        attempt: 0,
      });
      throw new GenerationError('GENERATION_PROVIDER_UNAVAILABLE', {
        jobId: input.jobId,
      });
    }
  }

  private resolveVerifier(): string {
    // The guard runs before any network or budget effect.
    this.assertReady();
    return this.config.verifierModel!;
  }

  /**
   * Daily check first (read-only), then the atomic per-job reservation so a
   * rejected attempt never inflates the job counter.
   */
  private async reserveBudget(
    jobId: string,
    gate: { probe: boolean },
  ): Promise<void> {
    try {
      const usedToday = await this.callLogs.countSince(manilaDayStart(this.now()));
      if (usedToday >= AI_DAILY_BUDGET) {
        throw new GenerationError('GENERATION_BUDGET_EXHAUSTED', {
          jobId,
          details: { limit: AI_DAILY_BUDGET },
        });
      }

      const usedForJob = await this.jobRepository.reserveAiCall(
        jobId,
        AI_CALLS_PER_JOB,
      );
      if (usedForJob === null) {
        throw new GenerationError('GENERATION_BUDGET_EXHAUSTED', {
          jobId,
          details: { limit: AI_CALLS_PER_JOB },
        });
      }
    } catch (error) {
      if (gate.probe) this.breaker.releaseProbe();
      throw error;
    }
  }

  private async log(
    jobId: string,
    purpose: AiCallPurpose,
    model: string,
    promptTokens: number | null,
    completionTokens: number | null,
    latencyMs: number,
    outcome: string,
    errorCode: string | null,
  ): Promise<void> {
    // Never pass prompt or completion text through this path.
    await this.callLogs.insert({
      jobId,
      purpose,
      model,
      promptTokens,
      completionTokens,
      latencyMs,
      outcome,
      errorCode,
    });
  }

  private backoff(attempt: number): number {
    const base = AI_RETRY_BACKOFF_MS[attempt] ?? AI_RETRY_BACKOFF_MS[0];
    return base + Math.floor(this.random() * MAX_JITTER_MS);
  }

  private withTimeout(caller?: AbortSignal): {
    signal: AbortSignal;
    timedOut: () => boolean;
    clear: () => void;
  } {
    const controller = new AbortController();
    let timedOut = false;
    if (caller?.aborted) controller.abort(caller.reason);
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    const onAbort = () => controller.abort(caller?.reason);
    caller?.addEventListener('abort', onAbort, { once: true });

    return {
      signal: controller.signal,
      timedOut: () => timedOut,
      clear: () => {
        clearTimeout(timer);
        caller?.removeEventListener('abort', onAbort);
      },
    };
  }
}
