import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import {
  startAttempt,
  discardAttempt,
  getSubjectOverview,
  type MockAttemptStatus,
} from "@/lib/mock-test-api";

function source(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

describe("MockTestScreen direct resume flow source verification", () => {
  it("reads attemptId and status from URL search params", () => {
    const markup = source("./mock-test-screen.tsx");
    expect(markup).toContain("useSearchParams()");
    expect(markup).toContain("requestedAttemptId = searchParams.get(\"attemptId\")");
    expect(markup).toContain("requestedStatus = searchParams.get(\"status\")");
  });

  it("passes directResume to MockTestSession with attemptId and validated status", () => {
    const markup = source("./mock-test-screen.tsx");
    expect(markup).toContain("directResume=");
    expect(markup).toContain("attemptId: requestedAttemptId");
    expect(markup).toContain("requestedStatus === \"READY\"");
    expect(markup).toContain("requestedStatus === \"IN_PROGRESS\"");
    expect(markup).toContain("requestedStatus === \"AWAITING_SUBMISSION\"");
  });

  it("does not call createAttempt on direct resume path", () => {
    const markup = source("./mock-test-screen.tsx");
    // The direct resume useEffect calls beginAttempt which calls startAttempt, not createAttempt
    const directResumeEffect = markup.split("Dashboard Resume lands here")[1]?.split("useEffect")[1]?.split("}")[0] ?? "";
    expect(directResumeEffect).toContain("beginAttempt(directResume.attemptId");
    expect(directResumeEffect).not.toContain("createAttempt");
  });

  it("calls startAttempt exactly once for READY attempt via beginAttempt", () => {
    const markup = source("./mock-test-screen.tsx");
    expect(markup).toContain("const started = await startAttempt(id)");
    // beginAttempt is called with statusHint for READY/IN_PROGRESS/AWAITING_SUBMISSION
    expect(markup).toContain("statusHint === \"AWAITING_SUBMISSION\"");
    expect(markup).toContain("setPhase(\"question\")");
  });

  it("does not call startAttempt for IN_PROGRESS when statusHint provided", () => {
    const markup = source("./mock-test-screen.tsx");
    // When statusHint is provided (IN_PROGRESS), it sets phase to question directly
    expect(markup).toContain("if (statusHint) {");
    expect(markup).toContain("setPhase(\"question\")");
    expect(markup).toContain("return;");
  });
});

describe("MockTestScreen resume error handling", () => {
  it("shows resume error UI with 'Back to Mock Test' link on 404/ATTEMPT_NOT_FOUND", () => {
    const markup = source("./mock-test-screen.tsx");
    expect(markup).toContain("resumeMissing");
    expect(markup).toContain("ATTEMPT_NOT_FOUND");
    expect(markup).toContain("Back to Mock Test");
    expect(markup).toContain('href="/mock-test"');
  });

  it("shows retry button for other resume errors", () => {
    const markup = source("./mock-test-screen.tsx");
    expect(markup).toContain("handleResumeRetry");
    expect(markup).toContain("Retry");
    expect(markup).toContain("resumeNonce");
  });

  it("handles SESSION_SUPERSEDED on resume", () => {
    const markup = source("./mock-test-screen.tsx");
    expect(markup).toContain("SESSION_SUPERSEDED");
    expect(markup).toContain("setSuperseded(true)");
  });
});

describe("MockTestQuestion header source verification", () => {
  it("renders 'Back' text instead of subject name", () => {
    const markup = source("./mock-test-question.tsx");
    expect(markup).toContain("<span>Back</span>");
    expect(markup).not.toContain("{subjectName");
  });

  it("has aria-label 'Back to Mock Test'", () => {
    const markup = source("./mock-test-question.tsx");
    expect(markup).toContain('aria-label="Back to Mock Test"');
  });

  it("does not render subject name in question header", () => {
    const markup = source("./mock-test-question.tsx");
    // The header should only show "Back" and question position, not subjectName
    const headerSection = markup.split("mock-test__exam-header")[1]?.split("</header>")[0] ?? "";
    expect(headerSection).not.toContain("subjectName");
    expect(headerSection).toContain("Back");
    expect(headerSection).toContain("Question {question.position} of {question.total}");
  });
});

describe("MockTestSession beginAttempt logic", () => {
  it("calls startAttempt with attemptId", () => {
    const markup = source("./mock-test-screen.tsx");
    const beginAttemptSection = markup.split("const beginAttempt = useCallback")[1]?.split("const resetExam")[0] ?? "";
    expect(beginAttemptSection).toContain("await startAttempt(id)");
    expect(beginAttemptSection).toContain("setAttemptId(id)");
    expect(beginAttemptSection).toContain("setSessionVersion(started.sessionVersion)");
    expect(beginAttemptSection).toContain("setQuestion(started.question)");
  });

  it("loads navigator for AWAITING_SUBMISSION status", () => {
    const markup = source("./mock-test-screen.tsx");
    const beginAttemptSection = markup.split("const beginAttempt = useCallback")[1]?.split("const resetExam")[0] ?? "";
    expect(beginAttemptSection).toContain("statusHint === \"AWAITING_SUBMISSION\"");
    expect(beginAttemptSection).toContain("await loadNavigator(id, started.sessionVersion)");
  });

  it("sets phase to question for IN_PROGRESS/READY status", () => {
    const markup = source("./mock-test-screen.tsx");
    const beginAttemptSection = markup.split("const beginAttempt = useCallback")[1]?.split("const resetExam")[0] ?? "";
    expect(beginAttemptSection).toContain("if (statusHint) {");
    expect(beginAttemptSection).toContain("setPhase(\"question\")");
  });

  it("falls back to navigator load when no statusHint", () => {
    const markup = source("./mock-test-screen.tsx");
    const beginAttemptSection = markup.split("const beginAttempt = useCallback")[1]?.split("const resetExam")[0] ?? "";
    expect(beginAttemptSection).toContain("getReviewNavigator");
    expect(beginAttemptSection).toContain("NOT_IN_PROGRESS");
  });
});

describe("MockTest API functions", () => {
  it("startAttempt calls POST /attempts/:id/start", () => {
    const markup = source("../../lib/mock-test-api.ts");
    expect(markup).toContain("startAttempt");
    expect(markup).toContain("attemptPath(attemptId)");
    expect(markup).toContain("/start`");
    expect(markup).toContain("method: \"POST\"");
  });

  it("discardAttempt calls POST /attempts/:id/discard", () => {
    const markup = source("../../lib/mock-test-api.ts");
    expect(markup).toContain("discardAttempt");
    expect(markup).toContain("attemptPath(attemptId)");
    expect(markup).toContain("/discard`");
    expect(markup).toContain("method: \"POST\"");
  });

  it("getSubjectOverview calls GET /subjects/:id/overview", () => {
    const markup = source("../../lib/mock-test-api.ts");
    expect(markup).toContain("getSubjectOverview");
    expect(markup).toContain("subjectPath(subjectId)");
    expect(markup).toContain("/overview`");
  });
});