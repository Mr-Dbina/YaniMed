import type { ChatAnswerResponse, ChatCitation } from "@/lib/types";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser-client";

export const MAX_PROMPT_LENGTH = 2000;
const REQUEST_TIMEOUT_MS = 70_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  "",
);

interface CachedGet {
  status: number;
  body: string;
}

const GET_CACHE_KEY = "yanimed:get-cache-v1";
const getCache = new Map<string, CachedGet>();
const refreshing = new Set<string>();

export function invalidateGetCache(): void {
  getCache.clear();
  refreshing.clear();
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(GET_CACHE_KEY);
  } catch {
    // Storage is optional; the in-memory cache still works.
  }
}

function loadGetCache(): void {
  if (typeof window === "undefined" || getCache.size > 0) return;
  try {
    const raw = window.sessionStorage.getItem(GET_CACHE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Record<string, CachedGet>;
    for (const [key, entry] of Object.entries(saved)) {
      if (typeof entry?.body === "string" && typeof entry?.status === "number") {
        getCache.set(key, entry);
      }
    }
  } catch {
    // Ignore a corrupt or unavailable session mirror.
  }
}

function saveGetCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(GET_CACHE_KEY, JSON.stringify(Object.fromEntries(getCache)));
  } catch {
    // Storage is optional; the in-memory cache still works.
  }
}

async function storeGet(key: string, response: Response): Promise<Response> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || !contentType.includes("application/json")) return response;
  const body = await response.text();
  getCache.set(key, { status: response.status, body });
  saveGetCache();
  return new Response(body, { status: response.status, headers: { "Content-Type": contentType } });
}

function refreshGet(key: string, path: string, init: RequestInit | undefined, headers: Headers): void {
  if (refreshing.has(key)) return;
  refreshing.add(key);
  void fetch(`${API_BASE_URL}${path}`, { ...init, signal: undefined, headers })
    .then((response) => storeGet(key, response))
    .catch(() => undefined)
    .finally(() => { refreshing.delete(key); });
}

async function getAccessToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const supabase = createSupabaseBrowserClient();
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}

export async function fetchWithAuth(path: string, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET") invalidateGetCache();
  const token = await getAccessToken();
  const headers = new Headers(init?.headers);
  const body = init?.body;
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  if (!isFormData) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const key = `${API_BASE_URL}${path}`;
  if (method === "GET" && typeof window !== "undefined") {
    loadGetCache();
    const cached = getCache.get(key);
    if (cached) {
      refreshGet(key, path, init, headers);
      return new Response(cached.body, {
        status: cached.status,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  return method === "GET" && typeof window !== "undefined"
    ? storeGet(key, response)
    : response;
}

export async function errorDetails(res: Response): Promise<{ message: string; code?: string }> {
  try {
    const body = (await res.json()) as { message?: string | string[] | { code?: unknown }; code?: unknown };
    let message: string | undefined;
    if (Array.isArray(body.message)) message = body.message.join(" ");
    else if (typeof body.message === "string" && body.message) message = body.message;
    const code = typeof body.code === "string"
      ? body.code
      : isRecord(body.message) && typeof body.message.code === "string"
        ? body.message.code
        : undefined;
    return {
      message: message ?? `Request failed with status ${res.status}`,
      ...(code !== undefined ? { code } : {}),
    };
  } catch {
    return { message: `Request failed with status ${res.status}` };
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCitation(value: unknown): value is ChatCitation {
  return isRecord(value) && typeof value.sourceId === "string" &&
    value.sourceId.trim().length > 0 &&
    (value.chapter === null || typeof value.chapter === "string") &&
    typeof value.page === "number" && Number.isInteger(value.page) && value.page > 0 &&
    (value.snippet === undefined || typeof value.snippet === "string");
}

function isAnswer(value: unknown): value is ChatAnswerResponse {
  if (!isRecord(value) || typeof value.answer !== "string" || !value.answer.trim() ||
      !Array.isArray(value.citations) || !value.citations.every(isCitation) ||
      !["ungrounded", "grounded", "insufficient_evidence"].includes(String(value.grounding)) ||
      !isRecord(value.metadata)) return false;
  const metadata = value.metadata;
  return metadata.gateway === "omniroute" &&
    typeof metadata.requestedModel === "string" && metadata.requestedModel.trim().length > 0 &&
    (metadata.servedModel === null || typeof metadata.servedModel === "string") &&
    (metadata.provider === null || typeof metadata.provider === "string") &&
    typeof metadata.durationMs === "number" && Number.isFinite(metadata.durationMs) &&
    metadata.durationMs >= 0 && (value.grounding !== "ungrounded" || value.citations.length === 0);
}

/**
 * Development-only endpoint. No retrieval grounding and no citations yet, so a
 * returned answer is the model's own text and nothing more.
 */
export async function requestAnswer(
  prompt: string,
  signal?: AbortSignal,
): Promise<ChatAnswerResponse> {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const res = await fetchWithAuth("/chat/answer", {
      method: "POST",
      body: JSON.stringify({ prompt: prompt.trim() }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const { message, code } = await errorDetails(res);
      throw new ApiError(message, res.status, code);
    }

    const body: unknown = await res.json();
    if (!isAnswer(body)) throw new ApiError("The API returned an invalid chat response. Please try again.");
    return body;
  } catch (err) {
    if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    if (timedOut) throw new ApiError("The answer timed out after 70 seconds. Please try again.");
    if (err instanceof ApiError) throw err;
    if (err instanceof SyntaxError) throw new ApiError("The API returned an invalid JSON response.");
    throw new ApiError(
      `Could not reach the API at ${API_BASE_URL}. Check the server and allowed frontend origin, then try again.`,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}