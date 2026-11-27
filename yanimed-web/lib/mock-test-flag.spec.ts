import { describe, expect, it } from "vitest";
import { isMockTestEnabled } from "./mock-test-flag";

describe("MOCK_TEST_ENABLED", () => {
  it("is on only for the exact string true", () => {
    expect(isMockTestEnabled({ MOCK_TEST_ENABLED: "true" })).toBe(true);
    expect(isMockTestEnabled({ NEXT_PUBLIC_MOCK_TEST_ENABLED: "true" })).toBe(true);
    expect(isMockTestEnabled({ MOCK_TEST_ENABLED: "TRUE" })).toBe(false);
    expect(isMockTestEnabled({ MOCK_TEST_ENABLED: "false" })).toBe(false);
    expect(isMockTestEnabled({})).toBe(false);
  });
});
