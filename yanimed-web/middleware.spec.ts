import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "./middleware";

describe("middleware subject navigation", () => {
  it("passes RSC requests through without a redirect", async () => {
    const response = await middleware(
      new NextRequest("http://localhost/subjects/subject-1?_rsc=abc"),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("passes prefetch requests through without a redirect", async () => {
    const request = new NextRequest("http://localhost/subjects/subject-1", {
      headers: { rsc: "1" },
    });
    const response = await middleware(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});
