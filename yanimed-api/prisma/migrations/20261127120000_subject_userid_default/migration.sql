-- Fixtures and scripts create Subjects without an explicit userId.
-- Default them to the legacy bootstrap user; production always passes userId.
ALTER TABLE "public"."Subject"
    ALTER COLUMN "userId" SET DEFAULT '00000000-0000-4000-8000-000000000001'::UUID;
