import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveLanguage } from "./i18n";
import { defaultReturnPath, getLastNonSettingsPath, rememberNonSettingsPath } from "./settings-context";

describe("resolveLanguage", () => {
  it("uses Filipino for fil/tl browsers on auto", () => {
    expect(resolveLanguage("auto", "fil-PH")).toBe("fil");
    expect(resolveLanguage("auto", "tl")).toBe("fil");
  });

  it("uses English for other browsers and honours explicit choices", () => {
    expect(resolveLanguage("auto", "en-US")).toBe("en");
    expect(resolveLanguage("fil", "en-US")).toBe("fil");
    expect(resolveLanguage("de", "fil-PH")).toBe("en");
  });
});

describe("settings return path", () => {
  beforeEach(() => {
    vi.stubEnv("MOCK_TEST_ENABLED", "false");
    vi.stubEnv("NEXT_PUBLIC_MOCK_TEST_ENABLED", "false");
  });

  it("falls back with the mock-test flag", () => {
    vi.stubEnv("NEXT_PUBLIC_MOCK_TEST_ENABLED", "true");
    expect(defaultReturnPath()).toBe("/dashboard");
    vi.stubEnv("NEXT_PUBLIC_MOCK_TEST_ENABLED", "false");
    expect(defaultReturnPath()).toBe("/subjects");
    vi.unstubAllEnvs();
  });

  it("uses the fallback when sessionStorage is unavailable", () => {
    expect(getLastNonSettingsPath()).toBe("/subjects");
    expect(() => rememberNonSettingsPath("/subjects/s1")).not.toThrow();
  });
});
