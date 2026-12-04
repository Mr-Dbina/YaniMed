import { type NextRequest, NextResponse } from "next/server";
import { createSupabaseMiddlewareClient } from "@/lib/supabase/middleware-client";

const PUBLIC_PATHS = ["/login"];

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isClientNavigation =
    request.nextUrl.searchParams.has("_rsc") ||
    request.headers.get("rsc") === "1" ||
    request.headers.has("next-router-prefetch");

  // RSC and prefetch requests must not trigger a remote auth lookup or a
  // redirect: either stalls App Router transitions into /subjects/[id].
  if (isClientNavigation) {
    return NextResponse.next({ request });
  }

  const { supabase, supabaseResponse } = await createSupabaseMiddlewareClient(request);

  const isPublicPath = PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(path + "/"));

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  const authenticated = Boolean(user) && !error;

  if (!authenticated && !isPublicPath) {
    const redirectUrl = new URL("/login", request.url);
    redirectUrl.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(redirectUrl);
  }

  if (authenticated && isPublicPath) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:png|svg|jpg|jpeg|gif|webp|mp4|webm|ico|woff|woff2|ttf|otf|css|js|map)$).*)",
  ],
};