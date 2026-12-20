// Builds yanimed-api and yanimed-web, then copies only what the desktop app
// needs into yanimed-desktop/staged. Never prints env values.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const desktop = path.resolve(__dirname, '..');
const root = path.resolve(desktop, '..');
const apiSrc = path.join(root, 'yanimed-api');
const webSrc = path.join(root, 'yanimed-web');
const staged = path.join(desktop, 'staged');
const apiOut = path.join(staged, 'api');
const webOut = path.join(staged, 'web');

function step(msg) { console.log(`[stage] ${msg}`); }
function fail(msg) { console.error(`[stage] FAILED: ${msg}`); process.exit(1); }

function run(cmd, args, cwd, extraEnv = {}) {
  step(`${cmd} ${args.join(' ')}  (in ${path.relative(root, cwd) || '.'})`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: cmd === 'npm' && process.platform === 'win32', env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) fail(`${cmd} ${args.join(' ')} exited with ${r.status}`);
}

function copy(from, to, filter) {
  if (!fs.existsSync(from)) fail(`missing ${from}`);
  fs.cpSync(from, to, { recursive: true, dereference: true, filter: filter || (() => true) });
}

function walk(dir, visit) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, visit); else visit(p, e.name);
  }
}

// Minimal .env parser: returns { NAME: value }. Values stay in memory only.
function parseEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (let line of fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

// 1. Clean
fs.rmSync(staged, { recursive: true, force: true });
fs.mkdirSync(staged, { recursive: true });

// 2. Build both apps. DESKTOP_BUILD=1 only switches next.config to output: standalone.
run('npm', ['run', 'build'], apiSrc);
run('npm', ['run', 'build'], webSrc, { DESKTOP_BUILD: '1' });

// 3. NEXT_PUBLIC_API_URL must point at localhost:3000 (baked into the web build).
{
  // Next's precedence for `next build`: process env, .env.production.local, .env.local, .env.production, .env
  let value = process.env.NEXT_PUBLIC_API_URL;
  for (const f of ['.env.production.local', '.env.local', '.env.production', '.env']) {
    if (value !== undefined) break;
    value = parseEnvFile(path.join(webSrc, f)).NEXT_PUBLIC_API_URL;
  }
  if (!value) fail('NEXT_PUBLIC_API_URL is not set for the web build (expected http://localhost:3000).');
  let u;
  try { u = new URL(value); } catch { fail('NEXT_PUBLIC_API_URL is not a valid URL.'); }
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  if (!['localhost', '127.0.0.1'].includes(u.hostname) || port !== '3000') {
    fail('NEXT_PUBLIC_API_URL in the web build does not point to localhost on port 3000. Fix yanimed-web/.env.local and rerun.');
  }
  let found = false;
  walk(path.join(webSrc, '.next', 'static'), (p) => {
    if (!found && p.endsWith('.js') && fs.readFileSync(p, 'utf8').includes(value)) found = true;
  });
  if (!found) fail('NEXT_PUBLIC_API_URL value was not found in the built client bundle.');
  step('NEXT_PUBLIC_API_URL check ok: localhost, port 3000');
}

// 4. Stage the API: dist, package.json, lockfile, prisma, production deps.
fs.mkdirSync(apiOut, { recursive: true });
copy(path.join(apiSrc, 'dist'), path.join(apiOut, 'dist'),
  (p) => !p.endsWith('.map') && !p.endsWith('.d.ts') && !p.endsWith('.tsbuildinfo'));
copy(path.join(apiSrc, 'package.json'), path.join(apiOut, 'package.json'));
copy(path.join(apiSrc, 'package-lock.json'), path.join(apiOut, 'package-lock.json'));
copy(path.join(apiSrc, 'prisma'), path.join(apiOut, 'prisma'));
// --ignore-scripts: @prisma/client's postinstall would generate without control; we generate explicitly next.
run('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], apiOut);
// Use the API's own prisma CLI (same version as @prisma/client); generate only, never touches the database.
const prismaCli = path.join(apiSrc, 'node_modules', 'prisma', 'build', 'index.js');
if (!fs.existsSync(prismaCli)) fail('yanimed-api/node_modules/prisma is missing. Run npm install in yanimed-api.');
run(process.execPath, [prismaCli, 'generate', '--schema', path.join('prisma', 'schema.prisma')], apiOut);
const engine = path.join(apiOut, 'node_modules', '.prisma', 'client', 'query_engine-windows.dll.node');
if (!fs.existsSync(engine)) fail('Prisma query engine for Windows x64 was not generated in staged/api.');
for (const f of fs.readdirSync(path.dirname(engine))) {
  if (/\.tmp\d+$/.test(f)) fs.rmSync(path.join(path.dirname(engine), f), { force: true });
}
step('Prisma query engine present (windows x64)');

// 5. Stage the web: standalone server + static + public.
const standalone = path.join(webSrc, '.next', 'standalone');
if (!fs.existsSync(standalone)) fail('yanimed-web/.next/standalone is missing; DESKTOP_BUILD gate did not apply.');
// When Next infers a parent folder as tracing root, server.js sits in a nested yanimed-web folder.
const serverDir = fs.existsSync(path.join(standalone, 'server.js')) ? standalone : path.join(standalone, 'yanimed-web');
if (!fs.existsSync(path.join(serverDir, 'server.js'))) fail('server.js not found in .next/standalone.');
if (serverDir !== standalone) fail('Standalone output is nested (tracing root is the repo root). Set outputFileTracingRoot in next.config and rerun.');
copy(standalone, webOut);
copy(path.join(webSrc, '.next', 'static'), path.join(webOut, '.next', 'static'));
copy(path.join(webSrc, 'public'), path.join(webOut, 'public'));

// 6. Icon (>= 256x256) for installer, window and tray.
copy(path.join(webSrc, 'public', 'icons', 'icon-512.png'), path.join(staged, 'icon.png'));

// 7. No env file may ship.
let removed = 0;
walk(staged, (p, name) => { if (name.startsWith('.env')) { fs.rmSync(p, { force: true }); removed++; } });
step(`removed ${removed} env file(s) from staged output`);

step('done');
