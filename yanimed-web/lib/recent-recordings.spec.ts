import { describe, expect, it } from "vitest";
import {
  formatDuration,
  generatedTitle,
  recordingsToEvict,
} from "./recent-recordings";

describe("recent recordings helpers", () => {
  it("formats duration as mm:ss", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(61_500)).toBe("01:02");
  });

  it("generates a title from the transcript or the timestamp", () => {
    expect(generatedTitle("Ask me about the heart", new Date())).toBe("Ask me about the heart");
    expect(generatedTitle(null, new Date())).toMatch(/^Recording /);
  });

  it("evicts only the oldest unsaved recordings past the cap", () => {
    const items = Array.from({ length: 21 }, (_, index) => ({
      id: `r${index}`,
      saved: index === 0 || index === 20,
    }));
    // Newest first: r0 is newest, r19 is the oldest unsaved item.
    expect(recordingsToEvict(items)).toEqual(["r19"]);
  });

  it("never evicts saved recordings", () => {
    const items = Array.from({ length: 21 }, (_, index) => ({
      id: `r${index}`,
      saved: true,
    }));
    expect(recordingsToEvict(items)).toEqual([]);
  });
});
