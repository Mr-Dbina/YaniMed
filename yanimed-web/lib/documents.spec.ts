import { describe, expect, it, vi } from "vitest";
import { documentFileUrl, fetchDocumentFile } from "./documents";

describe("document file URL resolution", () => {
  it("uses the same-origin Next.js route for any document id", () => {
    expect(documentFileUrl("doc-123")).toBe("/api/documents/doc-123/file");
    expect(documentFileUrl("a/b")).toBe("/api/documents/a%2Fb/file");
  });

  it("requests the same-origin route without an API base prefix", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response("pdf"));
    await fetchDocumentFile("doc-123", fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledWith("/api/documents/doc-123/file", {
      credentials: "same-origin",
    });
  });
});
