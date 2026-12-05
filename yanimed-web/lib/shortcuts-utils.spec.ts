import { describe, expect, it } from "vitest";
import { keyName, matches, type KeyState } from "@/lib/shortcuts-utils";

const event = (values: Partial<KeyState> & { key: string }): KeyState => values;

describe("keyName", () => {
  it("uses e.key for standard ASCII letters and digits", () => {
    expect(keyName(event({ key: "a", code: "KeyQ" }))).toBe("a");
    expect(keyName(event({ key: "S", code: "KeyS" }))).toBe("s");
    expect(keyName(event({ key: "5", code: "Digit5" }))).toBe("5");
  });

  it("resolves AZERTY physical KeyQ reporting 'a' to 'a'", () => {
    expect(keyName(event({ key: "a", code: "KeyQ" }))).toBe("a");
  });

  it("falls back to e.code for macOS Option+letter and Option+digit", () => {
    expect(keyName(event({ key: "®", code: "KeyR", alt: true }))).toBe("r");
    expect(keyName(event({ key: "¡", code: "Digit1", alt: true }))).toBe("1");
  });

  it("falls back to e.code for shifted punctuation", () => {
    expect(keyName(event({ key: "<", code: "Comma", shift: true }))).toBe(",");
    expect(keyName(event({ key: "?", code: "Slash", shift: true }))).toBe("/");
  });
});

describe("matches", () => {
  it("maps mod to Cmd on macOS", () => {
    expect(matches(event({ key: "s", code: "KeyS", mod: true }), "mod+Shift+S", true)).toBe(false);
    expect(matches(event({ key: "S", code: "KeyS", mod: true, shift: true }), "mod+Shift+S", true)).toBe(true);
  });

  it("maps mod to Ctrl on Windows and rejects Ctrl on macOS", () => {
    expect(matches(event({ key: "s", code: "KeyS", mod: true }), "mod+Shift+S", false)).toBe(false);
    expect(matches(event({ key: "S", code: "KeyS", mod: true, shift: true }), "mod+Shift+S", false)).toBe(true);
    const ctrlOnlyOnMac = event({ key: "s", code: "ControlLeft", mod: false });
    expect(matches(ctrlOnlyOnMac, "mod+Shift+S", true)).toBe(false);
  });

  it("matches Shift+, via code fallback", () => {
    expect(
      matches(event({ key: "<", code: "Comma", shift: true }), "mod+,", false),
    ).toBe(false);
    expect(
      matches(event({ key: "<", code: "Comma", shift: true, mod: true }), "mod+Shift+,", false),
    ).toBe(true);
  });

  it("matches macOS Option+digit and Option+letter", () => {
    expect(
      matches(event({ key: "¡", code: "Digit1", alt: true, mod: true }), "mod+Alt+1", true),
    ).toBe(true);
    expect(
      matches(event({ key: "®", code: "KeyR", alt: true, mod: true }), "mod+Alt+R", true),
    ).toBe(true);
  });

  it("matches AZERTY letter input", () => {
    expect(matches(event({ key: "a", code: "KeyQ" }), "A", false)).toBe(true);
    expect(matches(event({ key: "a", code: "KeyQ", shift: true }), "A", false)).toBe(false);
  });

  it("honours mod+/ in both platforms", () => {
    expect(matches(event({ key: "/", code: "Slash", mod: true }), "mod+/", true)).toBe(true);
    expect(matches(event({ key: "/", code: "Slash", mod: true }), "mod+/", false)).toBe(true);
  });
});
