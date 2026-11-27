-- Additive voice settings fields. No existing column, index, or pgvector object is altered or dropped.

ALTER TABLE "public"."UserSettings"
    ADD COLUMN IF NOT EXISTS "voiceId" TEXT NOT NULL DEFAULT 'breeze',
    ADD COLUMN IF NOT EXISTS "voiceLanguage" TEXT NOT NULL DEFAULT 'auto',
    ADD COLUMN IF NOT EXISTS "enableDictation" BOOLEAN NOT NULL DEFAULT true;
