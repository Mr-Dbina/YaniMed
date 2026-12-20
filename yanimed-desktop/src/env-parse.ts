// Pure .env helpers, kept free of Electron imports so `node -e` can test the compiled dist/env-parse.js.

export type Vars = Record<string, string>;

// Trim, then strip one matching pair of outer quotes when nothing but an optional "#comment" follows the
// closing quote (any spacing, including none). Anything else after it leaves the value unchanged, so
// validation flags it instead of silently truncating. Unquoted values lose only a whitespace-led " #..."
// comment, so a '#' inside a URL password survives.
export function unquote(raw: string): string {
  const v = raw.trim();
  const q = v[0];
  if (q === '"' || q === "'") {
    const end = v.indexOf(q, 1);
    if (end === -1) return v;
    const tail = v.slice(end + 1).trimStart();
    return tail === '' || tail.startsWith('#') ? v.slice(1, end) : v;
  }
  return v.replace(/\s+#.*$/, '');
}

export function unquoteAll(vars: Vars): Vars {
  return Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, unquote(v)]));
}

export function parseEnv(text: string): Vars {
  const out: Vars = {};
  for (let line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    line = line.replace(/^\uFEFF/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    out[m[1]] = unquote(m[2]);
  }
  return out;
}

// Names only; the value is never logged or returned.
export function validateDbUrls(vars: Vars): string[] {
  return ['DATABASE_URL', 'DIRECT_URL'].filter((n) => vars[n] && !/^postgres(ql)?:\/\//.test(vars[n]));
}

export function dbUrlError(bad: string[]): string {
  return `${bad.join(' and ')} must start with postgresql:// or postgres://. Check the value in your env file.`;
}
