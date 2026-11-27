-- Milestone 7 Phase 1: Supabase Auth + Multi-User Data Isolation
-- Adds User model, Subject.userId, backfills legacy subjects, and per-user unique indexes.
-- Preserves all existing raw-SQL indexes, triggers, CHECK constraints, and deferred FKs.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';

-- 1. Create the User table (stores Supabase auth.users.id as UUID)
CREATE TABLE "public"."User" (
    "id" UUID NOT NULL,
    "email" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- 2. Add userId column to Subject (nullable initially for backfill)
ALTER TABLE "public"."Subject"
    ADD COLUMN "userId" UUID;

-- 3. Create deterministic legacy bootstrap user
INSERT INTO "public"."User" ("id", "email")
VALUES ('00000000-0000-4000-8000-000000000001'::UUID, 'legacy@yanimed.local')
ON CONFLICT ("id") DO NOTHING;

-- 4. Backfill existing Subject rows with legacy userId
UPDATE "public"."Subject"
SET "userId" = '00000000-0000-4000-8000-000000000001'::UUID
WHERE "userId" IS NULL;

-- 5. Enforce NOT NULL on userId now that backfill is complete
ALTER TABLE "public"."Subject"
    ALTER COLUMN "userId" SET NOT NULL;

-- 6. Add FK from Subject.userId to User.id (ON DELETE CASCADE)
ALTER TABLE "public"."Subject"
    ADD CONSTRAINT "Subject_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "public"."User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- 7. Create index for userId lookups
CREATE INDEX "Subject_userId_idx" ON "public"."Subject"("userId");

-- 8. Drop old global unique index on Subject.name (it becomes per-user)
DROP INDEX IF EXISTS "Subject_name_key";

-- 9. Create per-user unique index on (userId, name)
CREATE UNIQUE INDEX "Subject_userId_name_key" ON "public"."Subject"("userId", "name");

-- 10. Drop old global case-insensitive unique index on Subject.name
DROP INDEX IF EXISTS "Subject_name_lower_key";

-- 11. Create per-user case-insensitive unique index on (userId, lower(name))
CREATE UNIQUE INDEX "Subject_userId_name_lower_key" ON "public"."Subject"("userId", lower("name"));

COMMIT;