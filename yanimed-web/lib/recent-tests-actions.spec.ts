import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function source(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

describe("Recent tests card", () => {
  it("does not render a View answers action", () => {
    const markup = source("../components/dashboard/dashboard-screen.tsx");
    expect(markup).not.toContain("View answers");
  });
});
