import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildResumeHref, type DashboardUnfinished } from "@/lib/dashboard-api";

function source(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

describe("DashboardScreen Resume flow source verification", () => {
  it("uses buildResumeHref for navigation instead of hardcoded /mock-test", () => {
    const markup = source("./dashboard-screen.tsx");
    expect(markup).toContain("buildResumeHref");
    expect(markup).toContain("router.push(buildResumeHref(item))");
    expect(markup).not.toContain('router.push("/mock-test")');
  });

  it("finds subject by backendSubjectId or id fallback", () => {
    const markup = source("./dashboard-screen.tsx");
    expect(markup).toContain("candidate.backendSubjectId === item.subjectId");
    expect(markup).toContain("candidate.id === item.subjectId");
  });
});

describe("DashboardScreen Discard flow source verification", () => {
  it("calls discardAttempt with attemptId", () => {
    const markup = source("./dashboard-screen.tsx");
    expect(markup).toContain("await discardAttempt(discardTarget.attemptId)");
  });

  it("refreshes dashboard on successful discard via retryToken", () => {
    const markup = source("./dashboard-screen.tsx");
    expect(markup).toContain("setRetryToken((token) => token + 1)");
  });

  it("shows confirmation dialog before discarding", () => {
    const markup = source("./dashboard-screen.tsx");
    expect(markup).toContain("ConfirmDialog");
    expect(markup).toContain("Discard attempt");
    expect(markup).toContain("onConfirm={() => void handleConfirmDiscard()}");
  });
});

describe("buildResumeHref integration with DashboardScreen", () => {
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

  it("generates URL that DashboardScreen would navigate to", () => {
    const href = buildResumeHref(baseItem);
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123&status=READY");
  });

  it("generates URL with IN_PROGRESS status", () => {
    const href = buildResumeHref({ ...baseItem, status: "IN_PROGRESS" });
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123&status=IN_PROGRESS");
  });

  it("generates URL with AWAITING_SUBMISSION status", () => {
    const href = buildResumeHref({ ...baseItem, status: "AWAITING_SUBMISSION" });
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123&status=AWAITING_SUBMISSION");
  });

  it("omits status for COMPLETED status", () => {
    const href = buildResumeHref({ ...baseItem, status: "COMPLETED" });
    expect(href).toBe("/mock-test?subjectId=subject-456&attemptId=attempt-123");
  });

  it("URL-encodes special characters in both IDs", () => {
    const item = { ...baseItem, attemptId: "att/123:a b&c", subjectId: "sub/456+x y" };
    const href = buildResumeHref(item);
    expect(href).toContain("attemptId=att%2F123%3Aa+b%26c");
    expect(href).toContain("subjectId=sub%2F456%2Bx+y");
  });
});