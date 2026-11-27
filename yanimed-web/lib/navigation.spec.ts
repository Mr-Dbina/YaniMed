import { describe, expect, it } from "vitest";
import { getNavItems } from "./navigation";

describe("sidebar navigation with MOCK_TEST_ENABLED", () => {
  it("shows Dashboard, Subjects and Mock Test when enabled", () => {
    expect(getNavItems(true).map((item) => item.href)).toEqual([
      "/dashboard",
      "/subjects",
      "/mock-test",
    ]);
  });

  it("hides Dashboard and Mock Test when disabled", () => {
    expect(getNavItems(false).map((item) => item.href)).toEqual(["/subjects"]);
  });
});
