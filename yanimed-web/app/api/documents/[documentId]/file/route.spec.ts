import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getSession = vi.fn();

vi.mock("@/lib/supabase/server-client", () => ({
  createSupabaseServerClient: async () => ({ auth: { getSession } }),
}));

vi.mock("@/lib/api", () => ({ API_BASE_URL: "http://localhost:4000" }));

import { GET } from "./route";

describe("document file route handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSession.mockResolvedValue({ data: { session: { access_token: "test-token" } } });
  });

  it("forwards the request with the bearer token to the matching backend endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("pdf", {
      headers: { "Content-Type": "application/pdf" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(
      new NextRequest("http://localhost:3000/api/documents/doc-123/file"),
      { params: Promise.resolve({ documentId: "doc-123" }) },
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("pdf");
    expect(fetchMock).toHaveBeenCalledWith("http://localhost:4000/documents/doc-123/file", {
      headers: { Authorization: "Bearer test-token" },
    });
  });
});
