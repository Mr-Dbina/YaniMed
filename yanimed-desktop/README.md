# YaniMed Desktop

A Windows desktop shell for YaniMed. It opens like a normal program: no terminals, no npm commands.
It wraps the existing `yanimed-api` and `yanimed-web` apps without changing them.

## Architecture

1. Electron starts and checks that ports 3000 and 3001 are free (if not, it shows an error and quits).
2. On first run it shows a setup page; settings are stored encrypted (Windows DPAPI via `safeStorage`) in `%APPDATA%\YaniMed\config.bin`.
3. It starts the built NestJS API (`resources\api\dist\main.js`) with Electron's own Node (`ELECTRON_RUN_AS_NODE=1`) on 127.0.0.1:3000.
4. When the API answers over HTTP, it starts the Next.js standalone server (`resources\web\server.js`) on 127.0.0.1:3001.
5. When the web server answers, the window loads http://localhost:3001 (the origin that login and CORS expect).
6. Server output goes to `%APPDATA%\YaniMed\logs` (rotated at 5 MB); Quit kills both server process trees.

## Build (on the developer laptop)

Requirements: `yanimed-api\.env`, `yanimed-web\.env.local` with `NEXT_PUBLIC_API_URL=http://localhost:3000`, and `npm install` done in both apps.

```powershell
cd yanimed-desktop
npm install
node node_modules/electron/install.js   # only if npm skipped Electron's download script
npm run dist                            # stage + compile + installer
```

- `npm run stage` builds both apps (the web one with `DESKTOP_BUILD=1`, which turns on Next's `output: "standalone"`) and copies what the app needs into `staged\`. It checks that `NEXT_PUBLIC_API_URL` points to localhost:3000 and removes every `.env*` file.
- `npm run dist` writes `release\YaniMed-Setup-0.1.0.exe`.
- `npm run dev` runs the shell from source against `staged\` (run `npm run stage` first).

`NEXT_PUBLIC_*` values (Supabase URL, anon key, API URL) are baked into the web build at build time. They are public by design. Server secrets are never in the installer.

## Install on another laptop

1. Copy `YaniMed-Setup-0.1.0.exe` by USB or Drive (it is too large for git).
2. Run it. It installs for the current user only, with no admin prompt. If SmartScreen warns, click "More info", then "Run anyway".
3. On first launch, click "Choose API env file…" and pick `yanimed-api\.env` (pick `.env.local` too if you have one). Then click "Choose web env file…" and pick `yanimed-web\.env.local`.
4. Click "Save and start YaniMed". The app opens within about a minute.

To change settings later: File > Reset configuration, then import again.

## Update

Build a new installer, copy it over, and run it. It installs over the old version. Your configuration is kept, because it lives in `%APPDATA%\YaniMed`, not in the install folder.

## Tray

Closing the window hides YaniMed to the tray. The tray menu has: Open, Start with Windows (off by default), Open logs folder, and Quit.

## Known limits

- Needs internet. The database (Supabase), file storage (R2), Gemini and Supabase login are all cloud services.
- The OmniRoute gateway at `OMNIROUTE_BASE_URL` must be reachable. If it runs locally, start it first.
- Ports 3000 and 3001 must be free. Close LaundryTrack or any `npm run start:dev` / `next start` before opening YaniMed.
- The installer is unsigned, so Windows SmartScreen shows a warning the first time.
- Both laptops use the same cloud database. Data is shared, and the app never changes the schema.
