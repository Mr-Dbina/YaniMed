-- Additive user settings and notification event storage.
-- No existing table, index, or pgvector object is altered or dropped.

CREATE TABLE "public"."UserSettings" (
    "userId" UUID NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'auto',
    "notifyResponses" BOOLEAN NOT NULL DEFAULT true,
    "notifyTasks" BOOLEAN NOT NULL DEFAULT true,
    "notifyUsage" BOOLEAN NOT NULL DEFAULT true,
    "enableMemory" BOOLEAN NOT NULL DEFAULT true,
    "customInstructions" TEXT,
    "referenceRecordHistory" BOOLEAN NOT NULL DEFAULT true,
    "yanimedVoice" BOOLEAN NOT NULL DEFAULT true,
    "librarySearch" BOOLEAN NOT NULL DEFAULT true,
    "connectorSearch" BOOLEAN NOT NULL DEFAULT false,
    "memoryNotes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "public"."NotificationEvent" (
    "id" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "href" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NotificationEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "NotificationEvent_userId_createdAt_idx" ON "public"."NotificationEvent"("userId", "createdAt");

CREATE UNIQUE INDEX "NotificationEvent_dedupeKey_key" ON "public"."NotificationEvent"("dedupeKey");

ALTER TABLE "public"."UserSettings" ADD CONSTRAINT "UserSettings_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."NotificationEvent" ADD CONSTRAINT "NotificationEvent_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
