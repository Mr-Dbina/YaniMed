import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, safeStorage, shell, Tray, type IpcMainInvokeEvent } from 'electron';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { dbUrlError, parseEnv, unquote, unquoteAll, validateDbUrls, type Vars } from './env-parse';

// Fixed by design: login redirects and the API's CORS allow-list depend on http://localhost:3001.
const API_PORT = 3000;
const WEB_PORT = 3001;
const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
const STARTUP_TIMEOUT_MS = 60_000;
const LOG_MAX_BYTES = 5 * 1024 * 1024;

// Names only. Values live encrypted in userData/config.bin and in memory.
const API_REQUIRED = [
  'DATABASE_URL', 'DIRECT_URL', 'SUPABASE_URL', 'GEMINI_API_KEY', 'OMNIROUTE_BASE_URL', 'OMNIROUTE_API_KEY',
  'R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ENDPOINT', 'R2_BUCKET_NAME', 'R2_JURISDICTION',
];
const API_OPTIONAL = [
  'CORS_ORIGINS', 'SUPABASE_JWT_SECRET', 'OMNIROUTE_PRIMARY_MODEL', 'OMNIROUTE_DRAFTER_MODEL', 'OMNIROUTE_VERIFIER_MODEL',
  'OMNIROUTE_FALLBACK_MODELS', 'ELEVENLABS_API_KEY', 'VOICE_PROVIDER', 'LOCAL_VOICE_BASE_URL', 'LOCAL_TTS_MODEL',
  'LOCAL_TTS_VOICE', 'LOCAL_STT_MODEL', 'LOCAL_STT_PROMPT', 'LOCAL_STT_LANGUAGE', 'LOCAL_TTS_TIMEOUT_MS',
  'LOCAL_STT_TIMEOUT_MS', 'MOCK_TEST_ENABLED', 'AI_DAILY_USAGE_LIMIT', 'STORAGE_LIMIT_MB', 'JSON_BODY_LIMIT',
  'PDF_OCR_MIN_CHARS', 'PDF_OCR_MIN_TEXT_CHARS_WITH_IMAGE', 'PDF_OCR_MIN_IMAGE_PIXELS', 'PDF_OCR_IMAGE_DETECTION',
  'PDF_OCR_PAGE_TIMEOUT_MS', 'PDF_OCR_DOC_BUDGET_MS', 'PDF_OCR_MAX_PAGES', 'PROCESSING_LEASE_MS',
  'PROCESSING_HEARTBEAT_MS', 'PROCESSING_JOB_MAX_MS', 'PROCESSING_MAX_ATTEMPTS',
];
const WEB_RUNTIME = ['MOCK_TEST_ENABLED', 'LIBRARY_DIR'];
const WEB_BUILD_TIME = ['NEXT_PUBLIC_API_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_MOCK_TEST_ENABLED'];
// Never forwarded: the shell owns the port; the rest are test-only switches.
const API_BLOCKED = new Set(['PORT', 'NODE_ENV', 'TEST_AUTH_BYPASS', 'YANIMED_TEST_DB']);

interface Config { api: Vars; web: Vars }

const userData = app.getPath('userData');
const logsDir = path.join(userData, 'logs');
const configFile = path.join(userData, 'config.bin');
const resRoot = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'staged');
const setupFile = path.join(app.getAppPath(), 'setup', 'setup.html');
const setupUrl = pathToFileURL(setupFile).href;

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let pending: Config = { api: {}, web: {} };
let starting = false;
const children: ChildProcess[] = [];

// ---------- logging ----------
function writeLog(name: string, text: string): void {
  const file = path.join(logsDir, `${name}.log`);
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > LOG_MAX_BYTES) fs.renameSync(file, path.join(logsDir, `${name}.1.log`));
    fs.appendFileSync(file, text);
  } catch { /* logging must never crash the shell */ }
}
function log(line: string): void {
  writeLog('shell', `${new Date().toISOString()} [shell] ${line}\n`);
}

// ---------- config (encrypted with safeStorage / DPAPI) ----------
function loadConfig(): Config | null {
  if (!fs.existsSync(configFile)) return null;
  try {
    const cfg = JSON.parse(safeStorage.decryptString(fs.readFileSync(configFile))) as Config;
    return { api: unquoteAll(cfg.api ?? {}), web: unquoteAll(cfg.web ?? {}) }; // heal values saved before quote stripping
  } catch {
    log('config could not be decrypted; setup required');
    return null;
  }
}
function saveConfig(cfg: Config): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows encryption (DPAPI) is not available.');
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, safeStorage.encryptString(JSON.stringify(cfg)));
}

// Child output can echo env values (e.g. a connection string in a Prisma error); mask them before writing logs.
function maskSecrets(text: string, env: Vars): string {
  for (const v of Object.values(env)) if (v.length >= 6) text = text.split(v).join('***');
  return text;
}

function missingRequired(cfg: Config): string[] {
  return API_REQUIRED.filter((n) => !cfg.api[n]?.trim());
}

// Status for the setup page: names and filled/empty only, never values.
function status(cfg: Config) {
  const row = (name: string, vars: Vars, kind: string) => ({ name, kind, filled: Boolean(vars[name]?.trim()) });
  const known = new Set([...API_REQUIRED, ...API_OPTIONAL]);
  return {
    api: [
      ...API_REQUIRED.map((n) => row(n, cfg.api, 'required')),
      ...API_OPTIONAL.map((n) => row(n, cfg.api, 'optional')),
      ...Object.keys(cfg.api).filter((n) => !known.has(n)).sort().map((n) => row(n, cfg.api, API_BLOCKED.has(n) ? 'ignored' : 'extra')),
    ],
    web: [
      ...WEB_RUNTIME.map((n) => row(n, cfg.web, 'optional')),
      ...WEB_BUILD_TIME.map((n) => row(n, cfg.web, 'build')),
    ],
    missing: missingRequired(cfg),
    invalid: validateDbUrls(cfg.api).length ? dbUrlError(validateDbUrls(cfg.api)) : null,
  };
}

// ---------- ports, processes, health ----------
function portInUse(port: number): Promise<boolean> {
  const connects = (host: string) => new Promise<boolean>((resolve) => {
    const s = net.connect({ host, port });
    s.setTimeout(1000);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => resolve(false));
  });
  const bindFails = () => new Promise<boolean>((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(true));
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve(false)));
  });
  return Promise.all([connects('127.0.0.1'), connects('::1'), bindFails()]).then((r) => r.some(Boolean));
}

function killTree(child: ChildProcess): void {
  if (child.pid && child.exitCode === null) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
}
function stopChildren(): void {
  for (const c of children.splice(0)) killTree(c);
}

function startChild(name: string, script: string, cwd: string, env: Vars): ChildProcess {
  if (!fs.existsSync(script)) throw new Error(`${name} entry not found at ${script}`);
  const child = spawn(process.execPath, [script], {
    cwd,
    env: { ...process.env, ...env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  const onData = (buf: Buffer) => {
    const text = maskSecrets(buf.toString(), env);
    writeLog(name, text);
    if (/query engine|query_engine|PrismaClientInitializationError/i.test(text) && /could not locate|not found|ENOENT/i.test(text)) {
      log(`prisma query engine missing (see ${name}.log); check staged api node_modules/.prisma/client`);
    }
  };
  child.stdout?.on('data', onData);
  child.stderr?.on('data', onData);
  child.on('error', (err) => {
    log(`${name} spawn error: ${err.message}`);
    if (!quitting) void fail(`The ${name.toUpperCase()} server could not be started: ${err.message}`);
  });
  child.on('exit', (code) => {
    log(`${name} exited with code ${code}`);
    if (!quitting && children.includes(child)) fail(`The ${name.toUpperCase()} server stopped unexpectedly (exit code ${code}).`);
  });
  return child;
}

function waitForHttp(port: number, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (child.exitCode !== null) return reject(new Error(`process exited with code ${child.exitCode}`));
      if (Date.now() > deadline) return reject(new Error(`no response on port ${port} within 60 seconds`));
      // Any HTTP response, including 404 or a redirect, means the server is up.
      const req = http.get({ host: '127.0.0.1', port, path: '/', timeout: 2000 }, (res) => { res.resume(); resolve(); });
      req.on('error', () => setTimeout(attempt, 500));
      req.on('timeout', () => req.destroy());
    };
    attempt();
  });
}

// ---------- dialogs ----------
async function fail(message: string): Promise<void> {
  if (quitting) return;
  log(`startup failure: ${message}`);
  stopChildren();
  const opts: Electron.MessageBoxOptions = {
    type: 'error',
    title: 'YaniMed',
    message: 'YaniMed could not start.',
    detail: message,
    buttons: ['Open logs folder', 'Quit'],
    defaultId: 1,
    noLink: true,
  };
  // Parent to the visible window so the dialog is not hidden behind it.
  const { response } = win?.isVisible() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
  if (response === 0) await shell.openPath(logsDir);
  quit();
}

// ---------- startup ----------
async function startServers(cfg: Config): Promise<void> {
  win?.loadURL(`${setupUrl}#starting`);
  for (const port of [API_PORT, WEB_PORT]) {
    const busy = await portInUse(port);
    log(`port check ${port}: ${busy ? 'in use' : 'free'}`);
    if (busy) {
      return fail(`Port ${port} is already in use. Close the other program that uses it and open YaniMed again.`);
    }
  }

  // cwd has no .env files, so the API reads only what the shell passes in.
  const apiCwd = path.join(userData, 'api-work');
  fs.mkdirSync(apiCwd, { recursive: true });
  const apiEnv: Vars = {};
  for (const [k, v] of Object.entries(cfg.api)) if (!API_BLOCKED.has(k)) apiEnv[k] = v;
  apiEnv.PORT = String(API_PORT);
  log(`spawning api on 127.0.0.1:${API_PORT} (${Object.keys(apiEnv).length} variable(s))`);
  const api = startChild('api', path.join(resRoot, 'api', 'dist', 'main.js'), apiCwd, apiEnv);
  try { await waitForHttp(API_PORT, api); } catch (e) {
    return fail(`The API did not start on port ${API_PORT}: ${(e as Error).message}.`);
  }
  log(`api up on ${API_PORT}`);

  const webEnv: Vars = {};
  for (const [k, v] of Object.entries(cfg.web)) if (!k.startsWith('NEXT_PUBLIC_')) webEnv[k] = v;
  Object.assign(webEnv, { PORT: String(WEB_PORT), HOSTNAME: '127.0.0.1', NODE_ENV: 'production' });
  log(`spawning web on 127.0.0.1:${WEB_PORT} (${Object.keys(webEnv).length} variable(s))`);
  const webDir = path.join(resRoot, 'web');
  const web = startChild('web', path.join(webDir, 'server.js'), webDir, webEnv);
  try { await waitForHttp(WEB_PORT, web); } catch (e) {
    return fail(`The web app did not start on port ${WEB_PORT}: ${(e as Error).message}.`);
  }
  log(`web up on ${WEB_PORT}`);

  win?.loadURL(WEB_ORIGIN);
}

function showSetup(): void {
  pending = loadConfig() ?? { api: {}, web: {} };
  win?.loadURL(setupUrl);
  win?.show();
}

async function resetConfiguration(): Promise<void> {
  const { response } = await dialog.showMessageBox({
    type: 'warning', title: 'YaniMed', message: 'Reset configuration?',
    detail: 'This deletes the saved settings on this computer and stops YaniMed. You will need to import the env files again.',
    buttons: ['Reset', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
  });
  if (response !== 0) return;
  stopChildren();
  starting = false;
  fs.rmSync(configFile, { force: true });
  log('configuration reset');
  pending = { api: {}, web: {} };
  win?.loadURL(setupUrl);
  win?.show();
}

function quit(): void {
  quitting = true;
  stopChildren();
  app.quit();
}

// ---------- window, menu, tray ----------
function iconPath(): string {
  return path.join(resRoot, 'icon.png');
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    show: false,
    title: 'YaniMed',
    icon: iconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win?.show(); });
  win.webContents.on('did-finish-load', () => {
    if (win?.webContents.getURL().startsWith(WEB_ORIGIN)) log('window loaded');
  });
  // Setup-page errors only; the web app's console is not mirrored into shell.log.
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error' && win?.webContents.getURL().startsWith(setupUrl)) log(`setup page error: ${e.message}`);
  });
  win.webContents.on('render-process-gone', (_e, d) => log(`renderer gone: ${d.reason} (exit code ${d.exitCode})`));

  const allowed = (url: string) => {
    try { return url.startsWith(setupUrl) || new URL(url).origin === WEB_ORIGIN; } catch { return false; }
  };
  win.webContents.on('will-navigate', (e, url) => {
    if (!allowed(url)) { e.preventDefault(); openExternal(url); }
  });
  win.webContents.on('will-redirect', (e, url) => {
    if (!allowed(url)) { e.preventDefault(); openExternal(url); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(WEB_ORIGIN + '/')) win?.loadURL(url);
    else openExternal(url);
    return { action: 'deny' };
  });
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win?.hide(); }
  });
}

function openExternal(url: string): void {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

function buildMenus(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Reset configuration', click: () => void resetConfiguration() },
      { label: 'Open logs folder', click: () => void shell.openPath(logsDir) },
      { type: 'separator' },
      { label: 'Quit', click: quit },
    ] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }] },
  ]));

  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }));
  tray.setToolTip('YaniMed');
  const refresh = () => tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: () => { win?.show(); win?.focus(); } },
    {
      label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }); refresh(); },
    },
    { label: 'Open logs folder', click: () => void shell.openPath(logsDir) },
    { type: 'separator' },
    { label: 'Quit', click: quit },
  ]));
  refresh();
  tray.on('double-click', () => { win?.show(); win?.focus(); });
}

// ---------- IPC (setup page only) ----------
function fromSetup(e: IpcMainInvokeEvent): boolean {
  return Boolean(e.senderFrame?.url.startsWith(setupUrl));
}

function registerIpc(): void {
  ipcMain.handle('setup:status', (e) => (fromSetup(e) ? status(pending) : null));

  ipcMain.handle('setup:import', async (e, kind: 'api' | 'web') => {
    if (!fromSetup(e) || (kind !== 'api' && kind !== 'web')) return null;
    const r = await dialog.showOpenDialog(win!, {
      title: kind === 'api' ? 'Select the API env file(s): yanimed-api\\.env (and .env.local)' : 'Select the web env file: yanimed-web\\.env.local',
      properties: ['openFile', 'multiSelections', 'showHiddenFiles', 'dontAddToRecent'],
    });
    if (r.canceled) return status(pending);
    // .env.local overrides .env, the same order the API uses today.
    const files = [...r.filePaths].sort((a, b) => Number(a.endsWith('.local')) - Number(b.endsWith('.local')));
    const vars: Vars = {};
    for (const f of files) Object.assign(vars, parseEnv(fs.readFileSync(f, 'utf8')));
    pending[kind] = vars;
    log(`imported ${Object.keys(vars).length} ${kind} variable(s) from ${files.length} file(s)`);
    return status(pending);
  });

  ipcMain.handle('setup:manual', (e, kind: 'api' | 'web', values: Vars) => {
    if (!fromSetup(e) || (kind !== 'api' && kind !== 'web') || typeof values !== 'object') return null;
    for (const [k, v] of Object.entries(values)) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === 'string' && unquote(v)) pending[kind][k] = unquote(v);
    }
    return status(pending);
  });

  ipcMain.handle('setup:save', async (e) => {
    if (!fromSetup(e)) {
      log(`save refused: sender is not the setup page`);
      return { ok: false, error: 'Request did not come from the setup page.' };
    }
    if (starting) return { ok: false, error: 'YaniMed is already starting.' };
    log(`saving setup (api=${Object.keys(pending.api).length}, web=${Object.keys(pending.web).length})`);
    pending.api = unquoteAll(pending.api);
    pending.web = unquoteAll(pending.web);
    const missing = missingRequired(pending);
    if (missing.length) {
      log(`save blocked: missing required ${missing.join(', ')}`);
      return { ok: false, missing };
    }
    const bad = validateDbUrls(pending.api);
    if (bad.length) {
      log(`save blocked: ${bad.join(', ')} not postgresql:// or postgres://`);
      return { ok: false, error: dbUrlError(bad) };
    }
    try { saveConfig(pending); } catch (err) {
      log(`save failed: ${(err as Error).message}`);
      return { ok: false, error: (err as Error).message };
    }
    log('setup saved to userData');
    starting = true;
    startServers(pending).catch((err) => fail(`Startup error: ${(err as Error).message}`));
    return { ok: true };
  });
}

// ---------- app lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { win?.show(); win?.focus(); });
  app.on('before-quit', () => { quitting = true; stopChildren(); });
  app.on('window-all-closed', () => { /* stay in tray */ });

  process.on('uncaughtException', (err) => log(`uncaught exception: ${err.stack ?? err.message}`));
  process.on('unhandledRejection', (reason) => log(`unhandled rejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`));

  app.whenReady().then(() => {
    fs.mkdirSync(logsDir, { recursive: true });
    log(`shell start ${app.getVersion()} packaged=${app.isPackaged}`);
    registerIpc();
    createWindow();
    buildMenus();
    const cfg = loadConfig();
    const bad = cfg ? validateDbUrls(cfg.api) : [];
    if (bad.length) log(`saved config invalid: ${bad.join(', ')} not postgresql:// or postgres://; setup required`);
    if (cfg && missingRequired(cfg).length === 0 && bad.length === 0) {
      starting = true;
      startServers(cfg).catch((err) => fail(`Startup error: ${(err as Error).message}`));
    }
    else showSetup();
  });
}
