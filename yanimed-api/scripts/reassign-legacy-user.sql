-- Reassign legacy user data to real Supabase auth user
-- Run with: psql -v new_user_id='<real-user-uuid>' -f scripts/reassign-legacy-user.sql
-- Legacy user UUID: 00000000-0000-4000-8000-000000000001

BEGIN;

-- ============================================================
-- 1. VERIFICATION: Count legacy-owned rows per table
-- ============================================================
\echo '=== LEGACY ROW COUNTS ==='

SELECT 'Subject' AS table_name, COUNT(*) AS legacy_count
FROM "Subject" WHERE "userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'Document' AS table_name, COUNT(*) AS legacy_count
FROM "Document" d
JOIN "Subject" s ON d."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'Chat' AS table_name, COUNT(*) AS legacy_count
FROM "Chat" c
JOIN "Subject" s ON c."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'GenerationJob' AS table_name, COUNT(*) AS legacy_count
FROM "GenerationJob" gj
JOIN "Subject" s ON gj."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'MockQuestion' AS table_name, COUNT(*) AS legacy_count
FROM "MockQuestion" mq
JOIN "Subject" s ON mq."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'MockAttempt' AS table_name, COUNT(*) AS legacy_count
FROM "MockAttempt" ma
JOIN "Subject" s ON ma."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'UploadAttempt' AS table_name, COUNT(*) AS legacy_count
FROM "UploadAttempt" ua
JOIN "Subject" s ON ua."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'DeletionJob' AS table_name, COUNT(*) AS legacy_count
FROM "DeletionJob" dj
JOIN "Subject" s ON dj."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

SELECT 'SubjectTopic' AS table_name, COUNT(*) AS legacy_count
FROM "SubjectTopic" st
JOIN "Subject" s ON st."subjectId" = s.id
WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

-- ============================================================
-- 2. VERIFICATION: Count real user's existing rows
-- ============================================================
\echo '=== REAL USER ROW COUNTS (before) ==='
\echo 'Replace :new_user_id with actual Supabase user UUID'

SELECT 'Subject' AS table_name, COUNT(*) AS real_user_count
FROM "Subject" WHERE "userId" = :'new_user_id';

SELECT 'Document' AS table_name, COUNT(*) AS real_user_count
FROM "Document" d
JOIN "Subject" s ON d."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

SELECT 'Chat' AS table_name, COUNT(*) AS real_user_count
FROM "Chat" c
JOIN "Subject" s ON c."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

SELECT 'GenerationJob' AS table_name, COUNT(*) AS real_user_count
FROM "GenerationJob" gj
JOIN "Subject" s ON gj."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

SELECT 'MockQuestion' AS table_name, COUNT(*) AS real_user_count
FROM "MockQuestion" mq
JOIN "Subject" s ON mq."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

SELECT 'MockAttempt' AS table_name, COUNT(*) AS real_user_count
FROM "MockAttempt" ma
JOIN "Subject" s ON ma."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

SELECT 'UploadAttempt' AS table_name, COUNT(*) AS real_user_count
FROM "UploadAttempt" ua
JOIN "Subject" s ON ua."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

SELECT 'DeletionJob' AS table_name, COUNT(*) AS real_user_count
FROM "DeletionJob" dj
JOIN "Subject" s ON dj."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

SELECT 'SubjectTopic' AS table_name, COUNT(*) AS real_user_count
FROM "SubjectTopic" st
JOIN "Subject" s ON st."subjectId" = s.id
WHERE s."userId" = :'new_user_id';

-- ============================================================
-- 3. CONFLICT CHECK: Legacy subjects with same name as real user's subjects
-- ============================================================
\echo '=== NAME CONFLICTS (case-sensitive) ==='
SELECT s_legacy.id AS legacy_subject_id, s_legacy.name AS legacy_name,
       s_real.id AS real_subject_id, s_real.name AS real_name
FROM "Subject" s_legacy
JOIN "Subject" s_real
  ON s_real."userId" = :'new_user_id'
 AND s_real.name = s_legacy.name
WHERE s_legacy."userId" = '00000000-0000-4000-8000-000000000001';

\echo '=== NAME CONFLICTS (case-insensitive) ==='
SELECT s_legacy.id AS legacy_subject_id, s_legacy.name AS legacy_name,
       s_real.id AS real_subject_id, s_real.name AS real_name
FROM "Subject" s_legacy
JOIN "Subject" s_real
  ON s_real."userId" = :'new_user_id'
 AND lower(s_real.name) = lower(s_legacy.name)
WHERE s_legacy."userId" = '00000000-0000-4000-8000-000000000001';

-- ============================================================
-- 4. REASSIGNMENT: Update Subject.userId from legacy to real user
-- ============================================================
\echo '=== REASSIGNING SUBJECTS ==='

-- First, check how many will be updated
SELECT COUNT(*) AS subjects_to_update
FROM "Subject"
WHERE "userId" = '00000000-0000-4000-8000-000000000001';

-- Update Subject.userId (cascades to all child tables via FK)
UPDATE "Subject"
SET "userId" = :'new_user_id'
WHERE "userId" = '00000000-0000-4000-8000-000000000001';

-- ============================================================
-- 5. POST-UPDATE VERIFICATION
-- ============================================================
\echo '=== VERIFICATION AFTER UPDATE ==='

-- No rows should reference legacy user
SELECT 'Subject' AS table_name, COUNT(*) AS legacy_remaining
FROM "Subject" WHERE "userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'Document', COUNT(*) FROM "Document" d JOIN "Subject" s ON d."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'Chat', COUNT(*) FROM "Chat" c JOIN "Subject" s ON c."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'GenerationJob', COUNT(*) FROM "GenerationJob" gj JOIN "Subject" s ON gj."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'MockQuestion', COUNT(*) FROM "MockQuestion" mq JOIN "Subject" s ON mq."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'MockAttempt', COUNT(*) FROM "MockAttempt" ma JOIN "Subject" s ON ma."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'UploadAttempt', COUNT(*) FROM "UploadAttempt" ua JOIN "Subject" s ON ua."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'DeletionJob', COUNT(*) FROM "DeletionJob" dj JOIN "Subject" s ON dj."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001'
UNION ALL
SELECT 'SubjectTopic', COUNT(*) FROM "SubjectTopic" st JOIN "Subject" s ON st."subjectId" = s.id WHERE s."userId" = '00000000-0000-4000-8000-000000000001';

-- Real user row counts after update
SELECT 'Subject' AS table_name, COUNT(*) AS real_user_count_after
FROM "Subject" WHERE "userId" = :'new_user_id'
UNION ALL
SELECT 'Document', COUNT(*) FROM "Document" d JOIN "Subject" s ON d."subjectId" = s.id WHERE s."userId" = :'new_user_id'
UNION ALL
SELECT 'Chat', COUNT(*) FROM "Chat" c JOIN "Subject" s ON c."subjectId" = s.id WHERE s."userId" = :'new_user_id'
UNION ALL
SELECT 'GenerationJob', COUNT(*) FROM "GenerationJob" gj JOIN "Subject" s ON gj."subjectId" = s.id WHERE s."userId" = :'new_user_id'
UNION ALL
SELECT 'MockQuestion', COUNT(*) FROM "MockQuestion" mq JOIN "Subject" s ON mq."subjectId" = s.id WHERE s."userId" = :'new_user_id'
UNION ALL
SELECT 'MockAttempt', COUNT(*) FROM "MockAttempt" ma JOIN "Subject" s ON ma."subjectId" = s.id WHERE s."userId" = :'new_user_id'
UNION ALL
SELECT 'UploadAttempt', COUNT(*) FROM "UploadAttempt" ua JOIN "Subject" s ON ua."subjectId" = s.id WHERE s."userId" = :'new_user_id'
UNION ALL
SELECT 'DeletionJob', COUNT(*) FROM "DeletionJob" dj JOIN "Subject" s ON dj."subjectId" = s.id WHERE s."userId" = :'new_user_id'
UNION ALL
SELECT 'SubjectTopic', COUNT(*) FROM "SubjectTopic" st JOIN "Subject" s ON st."subjectId" = s.id WHERE s."userId" = :'new_user_id';

-- ============================================================
-- 6. OPTIONAL: Delete legacy User row (COMMENTED - REVIEW FIRST)
-- ============================================================
-- Only uncomment after confirming no other tables reference legacy user
-- DELETE FROM "User" WHERE id = '00000000-0000-4000-8000-000000000001';

-- ============================================================
-- COMMIT (remove this line for dry-run)
-- ============================================================
COMMIT;

-- ============================================================
-- DRY-RUN INSTRUCTIONS
-- ============================================================
-- For dry-run, replace COMMIT; with ROLLBACK; above
-- Then run: psql -v new_user_id='<uuid>' -f scripts/reassign-legacy-user.sql
-- Review output, then change ROLLBACK to COMMIT and run again