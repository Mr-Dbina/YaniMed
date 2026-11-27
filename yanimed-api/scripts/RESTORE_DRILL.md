# Database backup and restore drill (M7.3)

## Backup

```powershell
npm run db:backup
```

`scripts/backup-db.ps1` writes `backups/yanimed-<timestamp>.dump` in PostgreSQL custom format. It connects with `DIRECT_URL` (falling back to `DATABASE_URL`) and exports **the whole database**, including `Document`, `Chunk` (with `embedding vector(768)` and `tsv`), `DocumentPage`, `MockQuestion`, `MockChoice`, `AiCallLog`, and all other tables. Restoring a dump therefore does **not** require re-embedding. Credentials are read into `PG*` variables in-process and are never printed.

The script verifies the dump with `pg_restore --list` before reporting success. Keep at least one dump off the application host.

## Restore drill — scratch target only

Run this at least once per release. **Never** point `DATABASE_URL`, `DIRECT_URL`, or `PGDATABASE` at the production database during the drill.

1. Create a scratch database on a non-production Postgres instance:

   ```sql
   CREATE DATABASE yanimed_restore_drill;
   ```

2. Restore into the scratch database (the connection string must be the scratch one):

   ```powershell
   $env:PGPASSWORD = '<scratch password>'
   pg_restore --schema=public --clean --if-exists --no-owner --no-privileges --dbname='postgresql://<scratch-host>:5432/yanimed_restore_drill' backups/yanimed-<timestamp>.dump
   ```

   `--schema=public` is required on Supabase-hosted scratch targets: without it, objects can land outside `public` and every Prisma query fails with "relation does not exist".

3. Verify the schema and that no migration is pending, using the scratch URL only:

   ```powershell
   $env:DATABASE_URL = 'postgresql://<scratch-host>:5432/yanimed_restore_drill'
   npm run db:status
   ```

   Do not run `prisma migrate dev`, `prisma migrate reset`, or `prisma db push`; the dump already contains the schema and the vector indexes.

4. Rebuild the ivfflat index in one `psql` session (Supabase defaults `maintenance_work_mem` to 32 MB, but `chunk_embedding_idx` needs about 33 MB):

   ```sql
   SET maintenance_work_mem = '64MB';
   REINDEX INDEX chunk_embedding_idx;
   ```

   `SET` is session-scoped, so both statements must run in the same `psql` session. Skip this step on non-Supabase targets whose `maintenance_work_mem` is already at least 64 MB.

5. Verify data landed, including embeddings. From `psql` on the scratch database:

   ```sql
   SELECT (SELECT count(*) FROM "Document") AS documents,
          (SELECT count(*) FROM "Chunk") AS chunks,
          (SELECT count(*) FROM "Chunk" WHERE embedding IS NOT NULL) AS embedded_chunks,
          (SELECT count(*) FROM "MockQuestion") AS questions;
   ```

   `embedded_chunks` must be greater than zero when the source database had embedded content.

6. Point a local API instance at the scratch URL and run the read-only smoke checks:

   ```powershell
   npm run test:e2e
   ```

7. Drop the scratch database when finished:

   ```sql
   DROP DATABASE yanimed_restore_drill;
   ```

## Manual steps still required

- Supply a real scratch Postgres connection string and run steps 1–7. This cannot run against the main database without explicit approval.
- Confirm `embedded_chunks > 0` and record the drill date and dump filename.

## Safety rules

- The backup is read-only with respect to the source database.
- The restore command must name the scratch database explicitly; `--clean --if-exists` only affects that target.
- Overwriting the main database is out of scope and requires explicit user approval plus a fresh backup.
