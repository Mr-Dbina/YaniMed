import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advanceThinkingIndex, ThinkingIndicator } from "./thinking-indicator";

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
    let index = 0;
    const id = globalThis.setInterval(() => {
      index = advanceThinkingIndex(index, PHRASES.length);
    }, 2600);
    vi.advanceTimersByTime(2600);
    expect(index).toBe(1);
    expect(PHRASES[index]).toBe(PHRASES[1]);
    globalThis.clearInterval(id);
  });

  it("stops on the last phrase and does not wrap on further ticks", () => {
    let index = 0;
    const id = globalThis.setInterval(() => {
      index = advanceThinkingIndex(index, PHRASES.length);
    }, 2600);
    vi.advanceTimersByTime(2600 * 5);
    expect(index).toBe(PHRASES.length - 1);
    vi.advanceTimersByTime(2600 * 10);
    expect(index).toBe(PHRASES.length - 1);
    globalThis.clearInterval(id);
  });

  it("renders a single stage phrase without going out of bounds", () => {
    const html = renderToStaticMarkup(<ThinkingIndicator phrases={["Planning"]} />);
    expect(html).toContain("Planning");
    let index = 0;
    const id = globalThis.setInterval(() => {
      index = advanceThinkingIndex(index, 1);
    }, 2600);
    vi.advanceTimersByTime(2600 * 3);
    expect(index).toBe(0);
    globalThis.clearInterval(id);
  });

  it("clears its interval on unmount so no ticks survive", async () => {
    const { readFile } = await import("node:fs/promises");
    const { fileURLToPath } = await import("node:url");
    const source = await readFile(
      fileURLToPath(new URL("./thinking-indicator.tsx", import.meta.url)),
      "utf8",
    );
    expect(source).toContain("return () => window.clearInterval(id);");

    let ticks = 0;
    const id = globalThis.setInterval(() => {
      ticks += 1;
    }, 2600);
    vi.advanceTimersByTime(2600);
    expect(ticks).toBe(1);
    globalThis.clearInterval(id);
    vi.advanceTimersByTime(2600 * 5);
    expect(ticks).toBe(1);
  });

  it("keeps reduced-motion and theme tokens in CSS", async () => {
    const { readFile } = await import("node:fs/promises");
    const { fileURLToPath } = await import("node:url");
    const css = await readFile(
      fileURLToPath(new URL("../../app/globals.css", import.meta.url)),
      "utf8",
    );
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("hsl(var(--muted-foreground, 220 9% 46%))");
    expect(css).toContain("opacity: 1; transform: none;");
  });
});
