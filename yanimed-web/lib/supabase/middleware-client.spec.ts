import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { hasValidAuthCookie } from "./middleware-client";

function token(expiresInSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expiresInSeconds }),
  ).toString("base64url");
  return `${header}.${payload}.signature`;
}

function requestWithToken(value: string): NextRequest {
  const request = new NextRequest("http://localhost/dashboard");
  request.cookies.set("sb-test-auth-token", value);
  return request;
}

describe("hasValidAuthCookie", () => {
  it("accepts an unexpired base64url auth cookie", () => {
    const session = Buffer.from(
      JSON.stringify({ access_token: token(600) }),
    ).toString("base64url");
    expect(hasValidAuthCookie(requestWithToken(`base64-${session}`))).toBe(true);
  });

  it("rejects an expired token", () => {
    const session = Buffer.from(
      JSON.stringify({ access_token: token(-60) }),
    ).toString("base64url");
    expect(hasValidAuthCookie(requestWithToken(`base64-${session}`))).toBe(false);
  });

  it("rejects missing or malformed cookies", () => {
    expect(hasValidAuthCookie(new NextRequest("http://localhost/dashboard"))).toBe(false);
    expect(hasValidAuthCookie(requestWithToken("not-json"))).toBe(false);
  });

  it("reads chunked auth cookies in order", () => {
    const session = `base64-${Buffer.from(
      JSON.stringify({ access_token: token(600) }),
    ).toString("base64url")}`;
    const request = new NextRequest("http://localhost/dashboard");
    request.cookies.set("sb-test-auth-token.1", session.slice(20));
    request.cookies.set("sb-test-auth-token.0", session.slice(0, 20));
    expect(hasValidAuthCookie(request)).toBe(true);
  });
});
