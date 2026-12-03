import { describe, expect, it } from "vitest";
import { buildResumeHref, type DashboardUnfinished } from "./dashboard-api";

describe("buildResumeHref", () => {
  const baseItem: DashboardUnfinished = {
    attemptId: "attempt-123",
    subjectId: "subject-456",
    subjectName: "Test Subject",
    status: "READY",
    answered: 5,
    total: 25,
    lastActivityAt: "2024-01-01T00:00:00Z",
    ageDays: 1,
    overFourteenDays: false,
  };

  it("returns direct-resume URL for READY attempt", () => {
    const item = { ...baseItem, status: "READY" };
    const href = buildResumeHref(item);
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123&status=READY");
  });

  it("returns direct-resume URL for IN_PROGRESS attempt", () => {
    const item = { ...baseItem, status: "IN_PROGRESS" };
    const href = buildResumeHref(item);
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123&status=IN_PROGRESS");
  });

  it("returns direct-resume URL for AWAITING_SUBMISSION attempt", () => {
    const item = { ...baseItem, status: "AWAITING_SUBMISSION" };
    const href = buildResumeHref(item);
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123&status=AWAITING_SUBMISSION");
  });

  it("omits status param for other statuses", () => {
    const item = { ...baseItem, status: "COMPLETED" };
    const href = buildResumeHref(item);
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123");
  });

  it("URL-encodes special characters in attemptId", () => {
    const item = { ...baseItem, attemptId: "att/123:a b&c" };
    const href = buildResumeHref(item);
    expect(href).toContain("attemptId=att%2F123%3Aa+b%26c");
  });

  it("URL-encodes special characters in subjectId", () => {
    const item = { ...baseItem, subjectId: "sub/456+x y" };
    const href = buildResumeHref(item);
    expect(href).toContain("subjectId=sub%2F456%2Bx+y");
  });

  it("encodes both IDs when both contain special characters", () => {
    const item = { ...baseItem, attemptId: "att/123:a b&c", subjectId: "sub/456+x y" };
    const href = buildResumeHref(item);
    expect(href).toContain("attemptId=att%2F123%3Aa+b%26c");
    expect(href).toContain("subjectId=sub%2F456%2Bx+y");
  });

  it("preserves status parameter with special chars in IDs", () => {
    const item = { ...baseItem, attemptId: "att/123", subjectId: "sub+456", status: "READY" };
    const href = buildResumeHref(item);
    expect(href).toBe("/mock-test?subjectId=sub%2B456&attemptId=att%2F123&status=READY");
  });
});