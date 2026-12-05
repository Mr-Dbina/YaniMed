# YaniMed Automation Scripts

Production-grade Windows automation for YaniMed API + Web. Runs at user logon with zero visible windows, strict `127.0.0.1` binding, supervised restarts, and safe update workflow.

## Quick Start

```powershell
# 1. Initial build (one time)
cd C:\Projects\YaniMed\yanimed-api; npm run build
cd C:\Projects\YaniMed\yanimed-web; npm run build

# 2. Start servers manually (for testing)
.\scripts\start-yanimed.ps1

# 3. Install autostart at Windows logon (one time, requires user auth)
.\scripts\install-autostart.ps1
# If script execution is blocked, run once:
# Set-ExecutionPolicy -Scope CurrentUser RemoteSigned

# 4. After any code changes, deploy with:
.\scripts\update-yanimed.ps1
```

## Scripts

| Script | Purpose |
|--------|---------|
| `start-yanimed.ps1` | Launches API (127.0.0.1:3000) + Web (127.0.0.1:3001) as hidden supervised background processes. Single-instance safe. |
| `stop-yanimed.ps1` | Stops ONLY tracked YaniMed processes (by PID tree), frees ports 3000/3001. |
| `update-yanimed.ps1` | **Primary deploy command.** Builds both projects while live, then atomic restart + health verification. On build failure: leaves live servers untouched, exits non-zero. |
| `install-autostart.ps1` | Registers per-user Task Scheduler task at logon (hidden, auto-restart, ignore-if-running). |
| `uninstall-autostart.ps1` | Removes the autostart task. |

## Ports & Binding

- **API**: `http://127.0.0.1:3000` (NestJS, compiled `dist/main.js`)
- **Web**: `http://127.0.0.1:3001` (Next.js `next start --port 3001 -H 127.0.0.1`)

Both bind **strictly to 127.0.0.1** — never `0.0.0.0`.

## Logs

All stdout/stderr captured to `C:\Projects\YaniMed\logs\`:

```
logs/
├── api.stdout.log
├── api.stderr.log
├── web.stdout.log
├── web.stderr.log
├── .yanimed-pids.json    # PID tracking (git-ignored)
├── *.log.1               # Rotated logs (5 MB threshold)
```

Log rotation: files > 5 MB are rotated to `.1` before each process (re)start.

## Supervision & Resilience

- **Restart loop**: Each service has a hidden supervisor. On unexpected exit (e.g., DB `P1001` at boot), it restarts with capped exponential backoff: 5s → 10s → 20s → 40s → 60s max. Backoff resets after 5 minutes healthy uptime.
- **Single-instance guard**: `start-yanimed.ps1` checks ports + PID file. Won't launch duplicate supervisors or error with `EADDRINUSE`.
- **PID tracking**: `stop-yanimed.ps1` kills only the tracked process trees (supervisor + children via `Win32_Process` parent-child lookup). Never touches unrelated `node.exe`.

## Update Workflow (`update-yanimed.ps1`)

1. Runs `npm run build` in **yanimed-api**, then **yanimed-web** (servers stay up).
2. If **either build fails**: exits non-zero, prints error, **live servers unchanged**.
3. If **both succeed**: `stop-yanimed.ps1` → `start-yanimed.ps1` → polls `http://127.0.0.1:3000` and `http://127.0.0.1:3001` for ~60s.
4. On success prints:
   ```
   Update complete. Hard-refresh the app (Ctrl+Shift+R) or reopen the PWA.
   ```
5. On health timeout: prints failure + exact log file paths.

> **⚠️ Next.js `NEXT_PUBLIC_*` variables are inlined at BUILD TIME.**
> If any `NEXT_PUBLIC_*` env var changes, you **MUST** run `update-yanimed.ps1` to rebuild the web app. The API reads env at runtime (no rebuild needed for API env changes).

## Autostart Details

- **Task name**: `YaniMed AutoStart`
- **Trigger**: At logon of current user (`$env:USERNAME`)
- **Principal**: Interactive (S4U), Limited (no admin)
- **Settings**: Hidden, `IgnoreNew` (skip if already running), restart 3× on failure (1 min interval)
- **No elevation required** for per-user registration.

To verify: Open *Task Scheduler* → *Task Scheduler Library* → `YaniMed AutoStart`.

## Manual Control

```powershell
# Start now (idempotent)
.\scripts\start-yanimed.ps1

# Stop now
.\scripts\stop-yanimed.ps1

# Check ports
netstat -ano | findstr ":3000 :3001"

# View logs
Get-Content C:\Projects\YaniMed\logs\api.stdout.log -Tail 50
Get-Content C:\Projects\YaniMed\logs\web.stderr.log -Tail 50
```

## Requirements

- Windows 10/11 with PowerShell 5.1+
- Node.js (in PATH)
- Projects built at least once (`npm run build` in both dirs)
- `.env` files present in each project (loaded by apps at runtime/build)

## Safety Notes

- **No PM2, NSSM, node-windows, or extra npm packages** — pure PowerShell + Task Scheduler.
- **No secrets in scripts** — apps load `.env` files themselves.
- **No `Stop-Process -Name node`** — only tracked PID trees terminated.
- **Build failure = no restart** — live servers survive failed deployments.