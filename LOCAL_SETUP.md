# Local Setup (Windows / PowerShell)

## 1. Required software

- Node.js (verified locally: v24.19.0). `npm` ships with Node; both workspaces have `package-lock.json`.
- Git.
- Python 3 (verified locally: 3.13.9) only for the OmniRoute Hugging Face state sync script (`omniroute/omniroute_sync.py`, needs `huggingface_hub`).
- A running PostgreSQL/Supabase-compatible database for the API (`DATABASE_URL`, `DIRECT_URL`).
- OmniRoute itself is installed from npm as `omniroute` (running command: `omniroute/dist/server-ws.mjs`). The `omniroute/` directory in this repo holds the Render Docker sync wrapper, not the app source.

Secrets go only into git-ignored env files: `yanimed-api/.env.local`, `yanimed-api/.env`, `yanimed-web/.env.local`. Copy the `.env.example` files as a starting point. Never commit real values.

## 2. Ports

| Port | Service | Verified against |
| ---- | ------- | ---------------- |
| `20128` | OmniRoute | Running process `omniroute/dist/server-ws.mjs`; `OMNIROUTE_BASE_URL=http://localhost:20128` in `yanimed-api/.env.local` |
| `3000` | `yanimed-api` (Nest) | `PORT=3000` default in `yanimed-api/src/config/env.validation.ts`; `npm run start:prod` |
| `3001` | `yanimed-web` (Next.js) | `next start --port 3001`; `CORS_ORIGINS=http://localhost:3001` |

OmniRoute's Render Dockerfile uses `PORT=7860`; that applies only to Render. Locally OmniRoute listens on `20128`. The API appends `/v1` itself, so `OMNIROUTE_BASE_URL` must NOT end in `/v1`.

## 3. Start order

1. **OmniRoute** (`20128`) — must be up before the API, because the API reads combos at startup.
2. **yanimed-api** (`3000`) — `cd yanimed-api; npm run start:prod` (or `npm run start:dev` for watch).
3. **yanimed-web** (`3001`) — `cd yanimed-web; npm run dev` (or `npm run build; npm start`).

Verify the API: `curl.exe http://localhost:3000/` should return `200`. Verify OmniRoute with the key check in section 5.

## 4. Restore OmniRoute state from the Hugging Face dataset

The `omniroute/` wrapper restores `/app/data` from a private Hugging Face dataset before the app starts, then pushes changes back on a timer.

1. Set `SYNC_REPO` to the dataset repository (for example `nickosd2015/omniroute-data`) and `HF_TOKEN` to a write token in the OmniRoute environment (Render dashboard for Render, local env for local runs).
2. Restore once before starting the app:
   `python3 omniroute/omniroute_sync.py restore`
3. Start the push loop alongside OmniRoute (the Docker entrypoint does this automatically):
   `python3 omniroute/omniroute_sync.py loop`
4. On shutdown, push final state:
   `python3 omniroute/omniroute_sync.py push-once`

Behavior from `omniroute/README.md` and `omniroute_sync.py`:

- `SYNC_INTERVAL` defaults to `300` seconds (**5 minutes**). Pushes happen only when the data hash changed. A change made less than about 5 minutes before a restart can be lost if the container is destroyed before the next push.
- On SIGTERM the entrypoint attempts one final push. Use graceful shutdown; a hard kill can lose up to one sync window.
- If the dataset is empty or unreachable, OmniRoute starts fresh. A failed restore is retried every 60 seconds and blocks pushes until it succeeds.
- SQLite files are copied with the SQLite backup API; `-wal`, `-shm`, lock files, `logs/`, and HF cache directories are excluded.
- `DATA_DIR` defaults to `/app/data`.

## 5. Create a local OmniRoute API key and configure the API

1. Open the local OmniRoute dashboard at `http://localhost:20128` and log in (first login uses `INITIAL_PASSWORD`).
2. Create a new API key in the dashboard for **this** instance. Copy it once.
3. Put it in `yanimed-api/.env.local` only, with no quotes or surrounding spaces:
   - `OMNIROUTE_API_KEY=<key-from-local-dashboard>`
   - `OMNIROUTE_BASE_URL=http://localhost:20128` (no `/v1` suffix)
   - `MOCK_TEST_ENABLED=true`
4. Remove any `OMNIROUTE_API_KEY=` line from `yanimed-api/.env` so only `.env.local` holds the secret.
5. Restart `yanimed-api` so it reloads env files.
6. Check the key (PowerShell; use `curl.exe`, not the `curl` alias):
   `curl.exe -s -o response.json -w "%{http_code}" http://localhost:20128/v1/models -H "Authorization: Bearer $key"`
   Expected: `200`. The JSON should include combos `yanimed`, `yanimed-draft`, and `yanimed-verify`.

Do not ask anyone to paste the key into chat; read it from the local dashboard or the session secret store.

## 6. Keys are instance-scoped

An API key generated in one OmniRoute instance (Render, another laptop, or a different `DATA_DIR`) will **never** work on another OmniRoute instance. Keys live in that instance's local/synced state. Generate a fresh key in each local dashboard and never reuse a key from another machine or from Render.
