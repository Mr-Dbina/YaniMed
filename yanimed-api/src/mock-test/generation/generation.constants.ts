/**
 * Approved M5 generation limits. The question count comes from the engine so
 * there is exactly one definition of 25 in the codebase.
 */
export {
  CHOICES_PER_QUESTION,
  LETTER_MAX,
  LETTER_MIN,
  QUESTIONS_PER_TEST,
} from '../engine/types.js';

/** Coverage rules. */
export const MIN_DISTINCT_TOPICS = 13;
export const MAX_QUESTIONS_PER_TOPIC = 2;

/** Runner limits. AI calls are capped separately inside the AI wrapper. */
export const DRAFT_ATTEMPTS_PER_SLOT = 3;
/** One replacement seed set per slot, never shared across slots. */
export const REPLACEMENTS_PER_SLOT = 1;
/** Extra slots used to backfill slots that exhausted their attempts. */
export const RESERVE_SLOTS = 6;
export const VALIDATOR_VERSION = 'validators-v1';

/** Stem length. */
export const STEM_MIN_SENTENCES = 1;
export const STEM_MAX_SENTENCES = 6;

/** Longest choice may not exceed 5x the shortest, ignoring tiny choices. */
export const CHOICE_LENGTH_RATIO_MAX = 5;

/** Duplicate detection. */
export const DUPLICATE_COSINE_THRESHOLD = 0.85;
export const DUPLICATE_EMBEDDING_DIMENSIONS = 768;
/** Same-page same-fact heuristic. */
export const SAME_FACT_QUOTE_DICE = 0.6;
export const SAME_FACT_KEY_CHOICE_MIN_CHARS = 6;

/** Citation quote matching. OCR pages get a lower floor. */
export const CITATION_QUOTE_MATCH = 0.9;
export const CITATION_QUOTE_MATCH_OCR = 0.8;

/** Content gate: eligible chunks and distinct physical pages. */
export const MIN_ELIGIBLE_CHUNKS = 30;
export const MIN_DISTINCT_PAGES = 25;

/** AI budget and limits. Retries count as calls. */
export const AI_CALLS_PER_JOB = 400;
export const AI_DAILY_BUDGET = 1_500;
export const AI_DAILY_TIME_ZONE = 'Asia/Manila';
export const AI_CALL_TIMEOUT_MS = 90_000;
export const AI_CALL_RETRIES = 3;
/** Wait before retry N+1. Jitter is added on top. */
export const AI_RETRY_BACKOFF_MS = [2_000, 4_000, 8_000] as const;
export const BREAKER_FAILURE_THRESHOLD = 5;
export const BREAKER_COOLDOWN_MS = 60_000;

/**
 * At most this many bank questions are embedded per job. Stored vectors are
 * reused; only missing or stale ones are embedded. Later refs are still checked
 * for same-page facts and are counted as skipped by Check C.
 */
export const BANK_EMBED_CAP = 60;

/** Job lifecycle. */
export const JOB_TIMEOUT_MS = 45 * 60_000;
export const HEARTBEAT_INTERVAL_MS = 30_000;
export const STALL_AFTER_MS = 120_000;
/** A job is failed after this many recovery claims. */
export const MAX_RECOVERIES = 3;

/**
 * Text heuristics. These are not product rules, but they must be stable so a
 * re-run classifies the same chunk the same way.
 */
export const MIN_ELIGIBLE_CHUNK_CHARS = 200;
export const HEADING_SCAN_LINES = 12;
export const PAGE_MATCH_MAX_CHARS = 20_000;

/**
 * Front-matter heuristics. Provisional: calibrate on real chunks before
 * treating these thresholds as product rules.
 */
export const FRONT_MATTER_SCAN_PAGES = 30;
export const CREDENTIAL_MIN = 6;
export const CREDENTIAL_PAIR_MIN = 3;
export const AFFILIATION_PAIR_MIN = 3;
