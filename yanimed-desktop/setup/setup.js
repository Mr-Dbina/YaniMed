'use strict';
const api = window.yanimed;
const $ = (id) => document.getElementById(id);

function showStarting() {
  const starting = location.hash === '#starting';
  $('starting').style.display = starting ? 'flex' : 'none';
  $('setup').style.display = starting ? 'none' : 'block';
  document.body.classList.toggle('starting', starting);
  document.title = starting ? 'YaniMed' : 'YaniMed setup';
  // Reached via hashchange after Save, the hidden video may not have autoplayed yet.
  if (starting) $('splash-video').play().catch(() => {});
}

function showSplashFallback() {
  $('splash-video').hidden = true;
  $('splash-fallback').hidden = false;
}
$('splash-video').addEventListener('error', showSplashFallback);
if ($('splash-video').error) showSplashFallback();

function message(text, isError) {
  $('message').textContent = text;
  $('message').className = isError ? 'error' : '';
}

function renderRows(listId, rows) {
  const ul = $(listId);
  ul.replaceChildren();
  for (const r of rows) {
    const li = document.createElement('li');
    let text = `${r.name}: ${r.filled ? 'filled' : 'empty'}`;
    if (r.kind === 'required') text += ' (required)';
    else if (r.kind === 'build') text += ' (built in)';
    else if (r.kind === 'extra') text += ' (extra, passed through)';
    else if (r.kind === 'ignored') text += ' (ignored, set by the app)';
    li.textContent = text;
    li.className = `${r.filled ? 'filled' : 'empty'} ${r.kind}`;
    ul.appendChild(li);
  }
}

// Manual-entry fields: built once from the names; inputs never get prefilled.
function renderForm(formId, rows) {
  const form = $(formId);
  if (form.childElementCount) return;
  for (const r of rows) {
    if (r.kind === 'build' || r.kind === 'ignored') continue;
    const label = document.createElement('label');
    label.textContent = r.name + (r.kind === 'required' ? ' (required)' : '');
    const input = document.createElement('input');
    input.type = 'password';
    input.name = r.name;
    input.autocomplete = 'off';
    label.appendChild(input);
    form.appendChild(label);
  }
}

function render(s) {
  if (!s) return;
  renderRows('rows-api', s.api);
  renderRows('rows-web', s.web);
  renderForm('manual-api', s.api);
  renderForm('manual-web', s.web);
  if (s.missing.length) message(`Missing required: ${s.missing.join(', ')}`, true);
  else if (s.invalid) message(s.invalid, true);
  else message('All required values are filled.', false);
}

async function applyManual(kind) {
  const values = {};
  for (const input of $(`manual-${kind}`).querySelectorAll('input')) {
    if (input.value.trim()) values[input.name] = input.value;
    input.value = '';
  }
  render(await api.setManual(kind, values));
}

$('import-api').addEventListener('click', async () => render(await api.importFile('api')));
$('import-web').addEventListener('click', async () => render(await api.importFile('web')));
$('apply-api').addEventListener('click', (e) => { e.preventDefault(); applyManual('api'); });
$('apply-web').addEventListener('click', (e) => { e.preventDefault(); applyManual('web'); });
$('save').addEventListener('click', async () => {
  const btn = $('save');
  if (btn.disabled) return;
  btn.disabled = true;
  message('Saving…', false);
  try {
    const r = await api.save();
    if (r && r.ok) return message('Saved. Starting YaniMed…', false);
    if (r && r.missing) message(`Cannot start. Missing required: ${r.missing.join(', ')}`, true);
    else message(`Cannot save: ${(r && r.error) || 'no response from the app'}`, true);
  } catch (err) {
    console.error(`save failed: ${err && err.message}`);
    message(`Cannot save: ${err && err.message}`, true);
  }
  btn.disabled = false;
});

// Surfaced to shell.log via the main process console-message listener.
window.addEventListener('error', (e) => console.error(`uncaught: ${e.message}`));
window.addEventListener('unhandledrejection', (e) => console.error(`unhandled rejection: ${e.reason && e.reason.message || e.reason}`));

window.addEventListener('hashchange', showStarting);
showStarting();
if (api) api.status().then(render);
else message('Setup bridge not available. Restart YaniMed.', true);
