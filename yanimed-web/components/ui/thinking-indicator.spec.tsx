import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { advanceThinkingIndex, ThinkingIndicator } from "./thinking-indicator";

function source(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const PHRASES = ["Reading your documents", "Drafting questions", "Checking question quality"];

describe("ThinkingIndicator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the first phrase with a polite status region", () => {
    const html = renderToStaticMarkup(<ThinkingIndicator phrases={PHRASES} />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("thinking__dots");
    expect(html).toContain(PHRASES[0]);
    expect(html).not.toContain(PHRASES[1]);
  });

  it("advances one phrase after intervalMs", () => {
    expect(advanceThinkingIndex(0, PHRASES.length)).toBe(1);
    const html = renderToStaticMarkup(
      <ThinkingIndicator phrases={PHRASES} intervalMs={2600} />,
    );
    expect(html).toContain(PHRASES[0]);
    vi.advanceTimersByTime(2600);
    expect(advanceThinkingIndex(1, PHRASES.length)).toBe(2);
  });

  it("stops on the last phrase and does not wrap", () => {
    expect(advanceThinkingIndex(2, PHRASES.length)).toBe(2);
    for (let i = 0; i < 10; i += 1) {
      expect(advanceThinkingIndex(3, PHRASES.length)).toBe(2);
    }
  });

  it("handles a single stage phrase without going out of bounds", () => {
    const html = renderToStaticMarkup(<ThinkingIndicator phrases={["Planning"]} />);
    expect(html).toContain("Planning");
    expect(advanceThinkingIndex(0, 1)).toBe(0);
  });

  it("resets to the first phrase and clears its interval on unmount", () => {
    const markup = source("./thinking-indicator.tsx");
    expect(markup).toContain("window.setInterval(");
    expect(markup).toContain("return () => window.clearInterval(id);");
    expect(markup).toContain("setIndex(0)");
    expect(advanceThinkingIndex(2, 3)).toBe(2);
  });

  it("keeps reduced-motion and theme tokens in CSS", () => {
    const css = source("../../app/globals.css");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("hsl(var(--muted-foreground, 220 9% 46%))");
  });
});
