# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

NestJS (TypeScript), Prisma ORM, PostgreSQL (Supabase), Vitest, Oxlint

## Users

Medical students preparing for the Physician Licensure Examination (PLE) in the Philippines. They study from their own uploaded PDFs (textbooks, reviewers, notes), need to practice with exam-style questions, and want to review efficiently during limited study windows.

## Product Purpose

YaniMed is a combined study platform that lets medical students upload their own PDFs, chat with them using retrieval-augmented generation (with verifiable citations), generate mock exam questions from their content, and listen to study materials via text-to-speech. Success means a student passes the PLE because they studied smarter: they got accurate answers grounded in their own materials, practiced with high-quality generated questions, and fit more review into their schedule using audio.

## Positioning

The only PLE-focused platform that combines three capabilities in one API: (1) PDF-first RAG chat where every answer cites the exact page and chunk from the student's own uploads, (2) AI-generated mock questions that mirror PLE style and are validated against the source material, and (3) voice synthesis for hands-free review. Neighboring products offer one or two; YaniMed delivers all three grounded in the student's personal library.

## Operating Context

- Students upload PDFs (textbooks, reviewers, lecture notes) → system extracts text (pdfjs + Tesseract OCR fallback), chunks, embeds (Gemini embeddings), stores in pgvector
- Chat: OmniRoute selects from multiple LLM providers (Gemini, OpenAI, etc.) to answer from retrieved chunks; every answer includes backend-verified citations (document + page)
- Mock tests: Generation jobs plan topics from uploaded docs, draft questions with a model, verify with a second model, embed for similarity search; students take timed attempts, get scored results with explanations
- Voice: Synthesize endpoints (ElevenLabs, VoiceStudio) turn text into audio for offline/hands-free study
- Background processing: Resumable jobs with lease-based concurrency, exponential backoff retries, reconciliation workers
- Deployed on Supabase (PostgreSQL + pgvector) + R2-compatible object storage for PDFs

## Capabilities and Constraints

- PDF processing: text extraction, OCR fallback, chunking (semantic + fixed-size), embedding (768-dim), hybrid search (vector + tsvector)
- Chat: multi-provider OmniRoute, citation verification, answer modes (GENERATED, RETRIEVAL_ONLY, NOT_FOUND), rating feedback
- Mock tests: topic planning, question generation (stem, lead-in, choices, explanations), verification, similarity deduplication, attempt lifecycle (timed, resumable), reporting
- Voice: multiple provider abstractions, audio validation, streaming responses
- Constraints: No user auth in schema (single-user per subject scope); migrations via `prisma migrate deploy` only (hybrid-search indexes); PDF processing is async/resumable; OCR is best-effort; embedding model is configurable per chunk

## Brand Commitments

Name: YaniMed (from "Yani" + "Med"). Voice: precise, encouraging, clinically credible. No invented testimonials, benchmarks, or pass-rate claims. Assets: none committed yet.

## Evidence on Hand

Real: Prisma schema (source of truth for data model), working PDF extraction pipeline (pdfjs-dist + Tesseract.js), OmniRoute multi-provider logic, mock test generation pipeline (plan → draft → verify → embed), voice provider abstractions. Absent: real student usage data, pass-rate metrics, comparative benchmarks, licensed medical content. Future work must not fabricate evidence.

## Product Principles

1. **Grounded in the student's own materials** — every answer, question, and audio clip traces back to their uploaded PDFs.
2. **Verifiable over fluent** — a cited wrong answer is better than an uncited confident one; citations are first-class, not decorative.
3. **Resumable by default** — PDF processing, generation jobs, and mock attempts survive interruptions; nothing starts from zero.
4. **Provider-agnostic intelligence** — OmniRoute and voice providers are swappable; the product owns the orchestration, not the models.
5. **PLE-specific, not generic** — question styles, topic taxonomy, and study flows target the Philippine licensure exam format.

## Accessibility & Inclusion

Voice synthesis enables eyes-free/hands-free study for commuting, fatigue, or visual impairment. PDF OCR fallback handles scanned/non-searchable reviewers. No product-specific accessibility standard established yet; WCAG 2.1 AA is the baseline for any future web UI.