# OmniRoute deployment (Render free + HF dataset state)

Runs diegosouzapw/omniroute as a Render free Docker web service. `/app/data`
is ephemeral, so it is restored at boot from a private Hugging Face dataset
and pushed back every 5 minutes when it changes.

## Files

- `Dockerfile` - child of diegosouzapw/omniroute:latest, adds Python sync deps
- `entrypoint.sh` - restore, start push loop, then run the original app command
- `omniroute_sync.py` - restore / push loop / one-shot push, SQLite-safe copies

## Render service settings

- Environment: Docker
- Root directory: `omniroute`
- Dockerfile path: `./Dockerfile`
- Health check path: `/healthz`
- Instance type: Free

## Environment variables

Secrets (set in the Render dashboard, never in git):

- `INITIAL_PASSWORD` - dashboard first-login password
- `JWT_SECRET` - 48-char hex session secret
- `HF_TOKEN` - write token for the private dataset repo
- `GEMINI_API_KEY` - provider key

Plain variables:

- `PORT=7860`
- `SYNC_REPO=nickosd2015/omniroute-data`
- `SYNC_INTERVAL=300`
- `OMNIROUTE_MEMORY_MB=384` (free instance has 512 MB RAM)

## State sync behavior

- Restore runs before the app starts. Empty or unreachable dataset means start
  fresh; a failed restore is retried every 60 s and blocks pushes until then.
- Push runs only when the data hash changed and never uploads an empty data dir.
- SQLite databases are copied with the sqlite3 backup API; `-wal`, `-shm`,
  lock files, `logs/`, `*.log` and HF cache dirs are excluded.
- On SIGTERM the entrypoint attempts one final push before exit.
