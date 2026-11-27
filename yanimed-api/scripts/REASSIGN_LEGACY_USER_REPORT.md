# Legacy User Reassignment Report

## Tables Affected

| Table | FK to Subject | Rows Updated Via | Notes |
|-------|---------------|------------------|-------|
| **Subject** | Direct (`userId`) | Direct UPDATE | Only table with `userId` column; cascades to all children |
| Document | `subjectId` → Subject | Cascade (Subject FK) | |
| Chat | `subjectId` → Subject | Cascade | |
| GenerationJob | `subjectId` → Subject | Cascade | |
| MockQuestion | `subjectId` → Subject | Cascade | |
| MockAttempt | `subjectId` → Subject | Cascade | |
| UploadAttempt | `subjectId` → Subject | Cascade | |
| DeletionJob | `subjectId` → Subject | Cascade | |
| SubjectTopic | `subjectId` → Subject | Cascade | |

All child tables use `ON DELETE CASCADE` from Subject. Updating `Subject.userId` reassigns ownership transitively.

## Unique Constraint Conflicts

**Subject** has two unique indexes involving `userId`:
1. `Subject_userId_name_key` on (`userId`, `name`) — case-sensitive
2. `Subject_userId_name_lower_key` on (`userId`, `lower(name)`) — case-insensitive

**Risk**: If the real user already owns a subject with the same name (case-insensitive) as a legacy subject, the UPDATE will fail with `P2002` unique violation.

**Resolution**: The script includes conflict detection queries (Section 3). If conflicts exist:
- Rename the legacy subject(s) before reassignment, OR
- Merge content into the real user's existing subject, OR
- Delete the duplicate legacy subject.

## Code Paths Still Using Prisma Default `userId`

These services accept `userId` as trailing optional param with `resolveDefaultUserId()` fallback. **Production callers always pass the JWT userId**, but tests/scripts may hit the default:

| File | Method | Line |
|------|--------|------|
| `src/subjects/subjects.service.ts` | `list`, `get`, `rename`, `documents`, `delete` | 17, 27, 38, 56, 67 |
| `src/subjects/initial-upload.service.ts` | `create`, `reserve`, `status` | 27, 74, 100 |
| `src/analytics/analytics.service.ts` | `getSummary`, `loadOverall`, `loadBySubject`, `loadByTopic` | 47, 54, 55, 56 |
| `src/dashboard/dashboard.service.ts` | `getDashboard`, `loadTotals`, `loadSubjects`, `loadFocusTopics`, `loadRecentTests`, `loadHeatmap`, `loadStudyDays`, `loadUnfinished` | 69, 76-82 |
| `src/retrieval/retrieval.service.ts` | `retrieve` | 65 |
| `src/chat/subject-chat.service.ts` | `answer` | 91 |
| `src/mock-test/exam.service.ts` | `createAttempt`, `startAttempt`, `answerQuestion`, `skipQuestion`, `getNavigator`, `getResult`, `getReview`, `discardAttempt` | 304, 402, 479, 546, 575, 694, 760, 825, 905, 921, 1011 |
| `src/mock-test/questions.service.ts` | `getQuestion`, `submitAnswer`, `reportQuestion`, `getQuarantinedQuestions`, `updateQuestion` | 57, 96, 158, 201 |
| `src/mock-test/generation/generation.service.ts` | `createJob`, `getActiveJob`, `getProgress`, `cancelJob` | 56, 110, 130, 165 |
| `src/pdf-objects/pdf-object.service.ts` | `findDuplicate` | 24 |

**Fix proposal**: Remove default parameter from production service methods; keep only in test helpers. Example:
```ts
// Before
async list(userId: string = resolveDefaultUserId()) { ... }

// After
async list(userId: string) { ... }  // caller must pass
```

## Steps to Run Safely

1. **Get real user UUID**:
   ```sql
   SELECT id, email FROM "User" WHERE email != 'legacy@yanimed.local';
   ```

2. **Dry-run** (review counts, check conflicts):
   ```bash
   psql -v new_user_id='<real-uuid>' -f scripts/reassign-legacy-user.sql
   # Ensure COMMIT is commented / ROLLBACK active
   ```

3. **Resolve any name conflicts** shown in Section 3 output.

4. **Execute for real**:
   - Change `ROLLBACK;` to `COMMIT;` in script
   - Re-run

5. **Verify**:
   - Confirm Section 5 shows `legacy_remaining = 0` for all tables
   - Confirm real user row counts = legacy_before + real_before

6. **Optional**: After verification, uncomment and run legacy User DELETE (Section 6).