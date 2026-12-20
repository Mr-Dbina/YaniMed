# Supabase keep-alive

## Why this exists

Supabase pauses Free plan projects that get too little database activity over a 7-day period. YaniMed's API runs on Render Free and the frontend on Vercel, so real traffic is irregular and the project has been paused before.

`.github/workflows/supabase-keepalive.yml` sends one real, read-only database request every day at 03:17 UTC:

```
GET {SUPABASE_URL}/rest/v1/Subject?select=id&limit=1
apikey: {SUPABASE_ANON_KEY}
Authorization: Bearer {SUPABASE_ANON_KEY}
```

- Table `Subject` (Prisma model `Subject`, no `@@map`, `public` schema). Column `id` only: a UUID, no user content.
- It is a GET through PostgREST. It writes nothing.
- It uses the anon key only. Never put the service role key here.
- If Row Level Security hides the rows from the anon role, the response is `200` with `[]`. That still reaches Postgres and counts as activity. Do not disable RLS or add policies for this.

## GitHub secrets to add

In GitHub: repository **Settings > Secrets and variables > Actions > New repository secret**.

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | Project URL from Supabase Dashboard > Project Settings > API, e.g. `https://<project-ref>.supabase.co` (no trailing path) |
| `SUPABASE_ANON_KEY` | The `anon` / publishable key from the same page |

## Run it manually

1. GitHub repository > **Actions** tab.
2. Select **Supabase keep-alive** in the left list.
3. Click **Run workflow** > **Run workflow** (branch `main`).

A green run logs `keepalive: HTTP 200`.

## Read a failed run

The log prints only the status code, never the URL, key or response body:

```
keepalive: HTTP 401, attempt 1 of 3, retrying in 20s
keepalive: HTTP 401, attempt 3 of 3, failing job
```

The job retries 3 times, 20 seconds apart, then fails.

| Status | Likely cause | Fix |
| --- | --- | --- |
| `000` | Timeout or DNS/connection error; project paused or URL wrong | Check project status in the Dashboard (Resume if paused); check the `SUPABASE_URL` secret |
| `401` / `403` | Wrong or rotated anon key | Update `SUPABASE_ANON_KEY` |
| `404` / `406` | Data API (PostgREST) turned off, or table `Subject` not exposed | See "If the Data API is off" below. Do not change Supabase settings just for this |
| `5xx` | Supabase incident or project restoring | Re-run later; check status.supabase.com |
| "secret ... is not set" | Secret missing | Add it (see above) |

GitHub emails the repository owner when a scheduled run fails (default notification settings).

### If the Data API is off

The REST request cannot work. Use a daily request to the deployed yanimed-api instead. Today the API has no unauthenticated endpoint that reads the database: `GET /` returns static text and `GET /ai/health` does not touch Postgres. Any database-reading endpoint needs a Supabase user token, which expires, so it is not suitable for a cron. This would need a decision before adding anything.

## GitHub 60-day limit

GitHub disables scheduled workflows in public repositories after 60 days without repository activity (no commits). It emails a warning first. Re-enable it from the Actions tab, or push any commit. The cron-job.org option below does not have this limit, so use it as a backup.

## Backup: cron-job.org

1. Sign in at cron-job.org > **Create cronjob**.
2. **URL**: `https://<project-ref>.supabase.co/rest/v1/Subject?select=id&limit=1`
3. **Schedule**: every day (e.g. 03:47 UTC, so it does not overlap the GitHub run).
4. **Advanced > Request method**: `GET`.
5. **Advanced > Headers**:
   - `apikey`: `<anon key>`
   - `Authorization`: `Bearer <anon key>`
6. **Notifications**: enable "notify on failure" (and optionally "notify when it succeeds again").
7. Save, then click **Test run** and check for status `200`.

Use the anon key only. cron-job.org stores it on their side; the anon key is designed to be public, but never paste the service role key there.
