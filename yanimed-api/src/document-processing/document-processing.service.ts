import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PdfExtractionService } from '../pdf-extraction/pdf-extraction.service.js';
import { EmbeddingService } from '../embeddings/embedding.service.js';
import { ProcessingJobRepository, type ClaimedJob } from './processing-job.repository.js';
import { classifyProcessingError } from './processing-error.js';
import { retryDelayMs } from './retry-policy.js';
import { LeaseLostError, type JobContext } from './processing-job.types.js';
import { NotificationsService } from '../notifications/notifications.service.js';

function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) return fallback;
  return parsed;
}

@Injectable()
export class DocumentProcessingService {
  private readonly logger = new Logger(DocumentProcessingService.name);
  private readonly owner = `${process.pid}:${randomUUID()}`;
  private readonly leaseMs = readPositiveInt('PROCESSING_LEASE_MS', 180_000);
  private readonly heartbeatMs = readPositiveInt('PROCESSING_HEARTBEAT_MS', 30_000);
  private readonly jobMaxMs = readPositiveInt('PROCESSING_JOB_MAX_MS', 3_600_000);
  private readonly maxAttempts = readPositiveInt('PROCESSING_MAX_ATTEMPTS', 4);
  private drainTail: Promise<void> = Promise.resolve();

  constructor(
    @Inject(ProcessingJobRepository) private readonly jobs: ProcessingJobRepository,
    @Optional() private readonly extraction?: PdfExtractionService,
    @Optional() private readonly embeddings?: EmbeddingService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private task(
    documentId: string,
    dedupeKey: string,
    title: string,
    message: string,
    eventType: string,
  ): Promise<unknown> | undefined {
    if (!this.notifications) return undefined;
    return this.notifications.emitForDocument(documentId, {
      category: 'TASKS',
      eventType,
      title,
      message,
      href: '/subjects',
      dedupeKey,
    }).catch(() => undefined);
  }

  schedule(documentId: string): void {
    void (async () => {
      try {
        const jobId = await this.jobs.enqueue(documentId, this.maxAttempts);
        if (jobId) {
          void this.task(documentId, `task:processing:${jobId}:queued`, 'Task created', 'Your task has been created.', 'PROCESSING_QUEUED');
        }
      } catch (error) {
        this.logger.warn(`Unable to enqueue document ${documentId}: ${error instanceof Error ? error.message : String(error)}`);
      }
      try {
        await this.drain(1);
      } catch (error) {
        this.logger.warn(`Document processing failed for ${documentId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    })();
  }

  async retry(documentId: string): Promise<void> {
    await this.jobs.retryFailed(documentId, this.maxAttempts);
    this.schedule(documentId);
  }

  async enqueueOrphans(limit: number): Promise<void> {
    const documentIds = await this.jobs.findOrphanDocumentIds(limit);
    for (const documentId of documentIds) {
      await this.jobs.enqueue(documentId, this.maxAttempts);
    }
  }

  drain(maxJobs: number = 1): Promise<void> {
    const run = this.drainTail.then(() => this.drainInternal(maxJobs));
    this.drainTail = run.then(() => undefined, () => undefined);
    return run;
  }

  private async drainInternal(maxJobs: number): Promise<void> {
    for (let processed = 0; processed < maxJobs; processed++) {
      const claimedAt = Date.now();
      const job = await this.jobs.claimNext(this.owner, this.leaseMs);
      if (!job) return;
      await this.runJob(job, claimedAt);
    }
  }

  private async runJob(job: ClaimedJob, claimedAt: number): Promise<void> {
    const ctx = this.jobs.createContext(job);
    void this.task(job.documentId, `task:processing:${job.id}:running`, 'Task processing', 'Your task is now processing.', 'PROCESSING_RUNNING');
    let localLeaseUntil = claimedAt + this.leaseMs;
    let heartbeatInFlight = false;
    let finished = false;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    let rejectLost!: (error: LeaseLostError) => void;
    const lost = new Promise<never>((_, reject) => {
      rejectLost = reject;
    });

    const markLost = () => {
      if (finished || ctx.lost) return;
      ctx.lost = true;
      rejectLost(new LeaseLostError());
      this.logger.warn(`Processing lease lost for job ${job.id}.`);
    };

    const pipeline = this.runPipeline(job, ctx);
    pipeline.catch(() => undefined);

    const deadline = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => {
        reject(this.timeBudgetExceeded());
      }, this.jobMaxMs);
      timer.unref?.();
      deadlineTimer = timer;
    });

    const heartbeatTimer = setInterval(() => {
      if (Date.now() > localLeaseUntil) markLost();
      if (heartbeatInFlight || ctx.lost) return;
      heartbeatInFlight = true;
      const heartbeatStartedAt = Date.now();
      void this.jobs.heartbeat(job, this.leaseMs).then(alive => {
        if (alive) {
          localLeaseUntil = heartbeatStartedAt + this.leaseMs;
          return;
        }
        markLost();
      }).catch(error => {
        this.logger.warn(`Processing heartbeat failed for job ${job.id}: ${error instanceof Error ? error.message : String(error)}`);
        if (Date.now() > localLeaseUntil) {
          markLost();
        }
      }).finally(() => {
        heartbeatInFlight = false;
      });
    }, this.heartbeatMs);
    heartbeatTimer.unref?.();

    try {
      await Promise.race([pipeline, deadline, lost]);
    } catch (error) {
      if (error instanceof LeaseLostError || ctx.lost) {
        this.logger.warn(`Stopping processing for job ${job.id} because its lease was lost.`);
        return;
      }

      const classified = classifyProcessingError(error);
      const errorMessage = classified.message;
      const errorCode = classified.code;
      const timedOut = errorCode === 'PROCESSING_TIME_BUDGET_EXCEEDED';
      if (timedOut) ctx.lost = true;
      const retryDelay = classified.policy === 'AUTO_RETRY' && !timedOut && job.attempt < job.maxAttempts
        ? retryDelayMs(job.attempt)
        : undefined;

      if (retryDelay === undefined) {
        void this.task(job.documentId, `task:processing:${job.id}:failed`, 'Task failed', 'Your task failed.', 'PROCESSING_FAILED');
        this.logger.warn(`Processing job ${job.id} failed with policy ${classified.policy}.`);
      } else {
        this.logger.warn(`Processing job ${job.id} scheduled for retry with policy ${classified.policy}: code=${errorCode} attempt=${job.attempt} delayMs=${retryDelay}.`);
      }

      try {
        await this.jobs.complete({
          job,
          success: false,
          errorCode,
          errorMessage,
          ...(retryDelay === undefined ? {} : { retry: { delayMs: retryDelay } }),
        });
      } catch (completeError) {
        if (completeError instanceof LeaseLostError) {
          this.logger.warn(`Stopping processing for job ${job.id} because its lease was lost.`);
        } else {
          this.logger.error(`Unable to record failure for job ${job.id}: ${completeError instanceof Error ? completeError.message : String(completeError)}`);
        }
      }
      if (timedOut) return;
    } finally {
      finished = true;
      clearInterval(heartbeatTimer);
      if (deadlineTimer) clearTimeout(deadlineTimer);
    }
  }

  private async runPipeline(job: ClaimedJob, ctx: JobContext): Promise<void> {
    if (!this.extraction) throw new Error('PDF extraction service is not available.');
    await this.extraction.processDocument(job.documentId, {}, ctx);

    if (ctx.lost) throw new LeaseLostError();

    if (!this.embeddings) throw new Error('Embedding service is not available.');
    await this.embeddings.embedDocument(job.documentId, ctx);

    if (ctx.lost) throw new LeaseLostError();

    const integrity = await this.embeddings.verifyDocumentEmbeddings(job.documentId);
    if (integrity.totalChunks === 0) {
      throw new Error('Document contains no extractable text.');
    }
    if (!integrity.isComplete) {
      throw new Error('Embedding integrity verification failed.');
    }

    await this.jobs.complete({ job, success: true });
    void this.task(job.documentId, `task:processing:${job.id}:succeeded`, 'Task completed', 'Your task has been completed.', 'PROCESSING_SUCCEEDED');
  }

  private timeBudgetExceeded(): Error {
    const error = new Error(`PROCESSING_TIME_BUDGET_EXCEEDED: job exceeded ${this.jobMaxMs}ms.`);
    (error as { code?: string }).code = 'PROCESSING_TIME_BUDGET_EXCEEDED';
    return error;
  }
}
