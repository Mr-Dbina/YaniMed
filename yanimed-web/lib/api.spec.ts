import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/browser-client", () => ({
  createSupabaseBrowserClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }) },
  }),
}));

import { fetchWithAuth, invalidateGetCache } from "./api";

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
  });
}

describe("fetchWithAuth GET cache", () => {
  beforeEach(() => {
    invalidateGetCache();
    vi.stubGlobal("window", {});
  });

  it("serves a repeated GET from cache while refreshing in the background", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({ value: 1 }));
    vi.stubGlobal("fetch", fetchMock);

    const first = await fetchWithAuth("/dashboard?range=all");
    expect(await first.json()).toEqual({ value: 1 });

    const second = await fetchWithAuth("/dashboard?range=all");
    expect(await second.json()).toEqual({ value: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("drops cached GETs after a mutation", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({ value: 1 }));
    vi.stubGlobal("fetch", fetchMock);

    await fetchWithAuth("/storage/overview");
    await fetchWithAuth("/storage/files/delete", { method: "POST", body: "{}" });
    await fetchWithAuth("/storage/overview");

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
