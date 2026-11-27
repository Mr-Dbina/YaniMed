import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function decodeBase64Url(value: string): string {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function jwtExpiry(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(decodeBase64Url(parts[1])) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

function sessionExpiry(value: string): number | null {
  const decoded = value.startsWith("base64-")
    ? decodeBase64Url(value.slice("base64-".length))
    : value;
  try {
    const session = JSON.parse(decoded) as {
      access_token?: unknown;
      expires_at?: unknown;
    };
    if (typeof session.access_token !== "string") return null;
    return jwtExpiry(session.access_token);
  } catch {
    return null;
  }
}

/**
 * Cheap, local check for an unexpired Supabase access token in the request
 * cookies. Used only to skip the remote auth lookup on client-side RSC
 * navigations; full document loads still get the real auth check.
 */
export function hasValidAuthCookie(request: NextRequest): boolean {
  const chunks = new Map<string, Map<number, string>>();
  for (const cookie of request.cookies.getAll()) {
    const match = /^(sb-.*-auth-token)(?:\.(\d+))?$/.exec(cookie.name);
    if (!match) continue;
    const name = match[1];
    const index = match[2] === undefined ? 0 : Number(match[2]);
    const parts = chunks.get(name) ?? new Map<number, string>();
    parts.set(index, cookie.value);
    chunks.set(name, parts);
  }

  for (const parts of chunks.values()) {
    const value = [...parts.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, chunk]) => chunk)
      .join("");
    const exp = sessionExpiry(value);
    if (exp !== null && exp * 1000 > Date.now()) return true;
  }
  return false;
}

export async function createSupabaseMiddlewareClient(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  return { supabase, supabaseResponse };
}