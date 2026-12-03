"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { useSubjectsStore } from "@/lib/stores/subjects-store";
import { discardAttempt } from "@/lib/mock-test-api";
import {
  DashboardApiError,
  buildResumeHref,
  getDashboard,
  type DashboardBandLabel,
  type DashboardData,
  type DashboardRange,
  type DashboardUnfinished,
} from "@/lib/dashboard-api";
import { ConfirmDialog } from "@/components/mock-test/confirm-dialog";
import { ScrollReveal } from "@/components/ui/scroll-reveal";
import { DashboardHeatmap } from "@/components/dashboard/dashboard-heatmap";
import { DashboardUnfinishedTests } from "@/components/dashboard/dashboard-unfinished";
import { formatManilaShortDate } from "@/components/dashboard/format";
import { DashboardSkeletonBody } from "@/components/skeletons/app-skeletons";

const RANGE_OPTIONS: { value: DashboardRange; label: string }[] = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "all", label: "All" },
];

const BANDS: Record<Exclude<DashboardBandLabel, "NO_DATA">, { text: string; bar: string; badge: string }> = {
  BAD: {
    text: "Bad",
    bar: "bg-[hsl(var(--destructive))]",
    badge: "bg-[hsl(var(--danger-soft))] text-[hsl(var(--foreground))]",
  },
  GOOD: {
    text: "Good",
    bar: "bg-[hsl(var(--amber))]",
    badge: "bg-[hsl(var(--amber-soft))] text-[hsl(var(--foreground))]",
  },
  EXCELLENT: {
    text: "Excellent",
    bar: "bg-[hsl(var(--success))]",
    badge: "bg-[hsl(var(--success-soft))] text-[hsl(var(--foreground))]",
  },
};

function band(label: DashboardBandLabel) {
  return label === "NO_DATA" ? null : BANDS[label];
}

const panel = "rounded-xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-4";
const cardTitle = "m-0 text-[15px] font-semibold text-[hsl(var(--foreground))]";
const subtitle = "text-[13px] text-[hsl(var(--muted-foreground))]";
const subjectGrid =
  "mt-3 grid grid-cols-[minmax(0,1fr)_40px_72px] items-center gap-x-2.5 gap-y-1.5 sm:grid-cols-[90px_minmax(0,1fr)_40px_72px]";

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className={`${panel} flex flex-col gap-1`}>
      <span className={subtitle}>{label}</span>
      <span className="text-[26px] font-medium leading-tight text-[hsl(var(--foreground))] tabular">{value}</span>
    </div>
  );
}

export function DashboardScreen() {
  const router = useRouter();
  const subjects = useSubjectsStore((state) => state.subjects);
  const setActiveSubject = useSubjectsStore((state) => state.setActiveSubject);

  const [range, setRange] = useState<DashboardRange>("all");
  const [retryToken, setRetryToken] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data: DashboardData | null;
    error: string | null;
  } | null>(null);

  const requestKey = `${range}:${retryToken}`;
  const loading = result?.key !== requestKey;
  const rawData = result?.key === requestKey ? result.data : null;
  const mapSubjectName = (subjectId: string, fallback: string) => {
    const match = subjects.find(s => s.backendSubjectId === subjectId || s.id === subjectId);
    return match?.name ?? fallback;
  };
  const data = rawData ? {
    ...rawData,
    subjects: rawData.subjects.map(s => ({ ...s, name: mapSubjectName(s.subjectId, s.name) })),
    focusTopics: rawData.focusTopics.map(t => ({ ...t, subjectName: mapSubjectName(t.subjectId, t.subjectName) })),
    recentTests: rawData.recentTests.map(rt => ({ ...rt, subjectName: mapSubjectName(rt.subjectId, rt.subjectName) })),
    unfinished: rawData.unfinished.map(u => ({ ...u, subjectName: mapSubjectName(u.subjectId, u.subjectName) })),
  } : null;
  const error = result?.key === requestKey ? result.error : null;

  const [discardTarget, setDiscardTarget] = useState<DashboardUnfinished | null>(null);
  const [discardBusy, setDiscardBusy] = useState(false);
  const [discardError, setDiscardError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++requestIdRef.current;

    void getDashboard(range, controller.signal)
      .then((next) => {
        if (requestIdRef.current !== requestId) return;
        setResult({ key: requestKey, data: next, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || requestIdRef.current !== requestId) return;
        setResult({
          key: requestKey,
          data: null,
          error:
            err instanceof DashboardApiError
              ? err.message
              : "Something went wrong while loading the dashboard.",
        });
      });

    return () => controller.abort();
  }, [range, requestKey, subjects]);

  const handleResume = (item: DashboardUnfinished) => {
    const subject = subjects.find(
      (candidate) =>
        candidate.backendSubjectId === item.subjectId ||
        candidate.id === item.subjectId,
    );
    if (subject) setActiveSubject(subject.id);
    router.push(buildResumeHref(item));
  };

  const handleConfirmDiscard = async () => {
    if (!discardTarget) return;
    setDiscardBusy(true);
    setDiscardError(null);
    try {
      await discardAttempt(discardTarget.attemptId);
      setDiscardTarget(null);
      setRetryToken((token) => token + 1);
    } catch (err) {
      setDiscardError(
        err instanceof Error ? err.message : "Could not discard this attempt. Please try again.",
      );
    } finally {
      setDiscardBusy(false);
    }
  };

  const subjectRows = data ? (() => {
    const rows = [...data.subjects];
    for (const subject of subjects) {
      const key = subject.backendSubjectId ?? subject.id;
      if (rows.some((row) => row.subjectId === key || row.subjectId === subject.id)) continue;
      rows.push({
        subjectId: key,
        name: subject.name,
        averagePercent: null,
        label: "NO_DATA",
      });
    }
    return rows.map((row) => ({ ...row, name: mapSubjectName(row.subjectId, row.name) }));
  })() : [];
  const scoredSubjects = subjectRows.filter((row) => typeof row.averagePercent === "number");
  const averageScore = scoredSubjects.length > 0
    ? `${Math.round(scoredSubjects.reduce((sum, row) => sum + (row.averagePercent ?? 0), 0) / scoredSubjects.length)}%`
    : "--";

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-3.5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-4">
          <span className="inline-flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl bg-[hsl(var(--primary-tint))] text-[hsl(var(--primary))]" aria-hidden="true">
            <LayoutGrid size={26} aria-hidden="true" />
          </span>
          <div>
            <h1 className="m-0 text-2xl font-semibold text-[hsl(var(--foreground))]">Dashboard</h1>
            <p className={`m-0 mt-0.5 ${subtitle}`}>Your study progress and performance.</p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Dashboard range"
          className="inline-flex overflow-hidden rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))]"
        >
          {RANGE_OPTIONS.map((option) => {
            const active = range === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setRange(option.value)}
                className={`px-3.5 py-1.5 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[hsl(var(--ring))] ${
                  active
                    ? "bg-[hsl(var(--primary))] font-semibold text-[hsl(var(--primary-foreground))]"
                    : "text-[hsl(var(--muted-foreground))] hover:bg-[hsl(var(--muted))] hover:text-[hsl(var(--foreground))]"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </header>

      {loading && <DashboardSkeletonBody />}

      {!loading && error && (
        <div role="alert" className={panel}>
          <p className="m-0 text-[13px] text-[hsl(var(--destructive))]">{error}</p>
          <button
            type="button"
            className="mt-2.5 inline-flex items-center justify-center rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-4 py-2 text-[13px] font-medium text-[hsl(var(--foreground))] hover:bg-[hsl(var(--muted))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--ring))]"
            onClick={() => setRetryToken((token) => token + 1)}
          >
            Retry
          </button>
        </div>
      )}

      {data && (
        <>
          {data.unfinished.length > 0 && (
            <DashboardUnfinishedTests
              items={data.unfinished}
              busy={discardBusy}
              error={discardError}
              onResume={handleResume}
              onDiscard={(item) => {
                setDiscardError(null);
                setDiscardTarget(item);
              }}
            />
          )}

          <section aria-label="Study totals" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <ScrollReveal delay={0} className="h-full"><StatCard label="Tests Completed" value={String(data.totals.testsTaken)} /></ScrollReveal>
            <ScrollReveal delay={60} className="h-full">
              <StatCard
                label="Average Score"
                value={data.totals.testsTaken === 0 ? "--" : averageScore}
              />
            </ScrollReveal>
            <ScrollReveal delay={120} className="h-full"><StatCard label="Questions Answered" value={String(data.totals.questionsAnswered)} /></ScrollReveal>
            <ScrollReveal delay={180} className="h-full">
              <StatCard
                label="Study Streak"
                value={`${data.study.currentStreak} ${data.study.currentStreak === 1 ? "day" : "days"}`}
              />
            </ScrollReveal>
          </section>

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            <ScrollReveal delay={0} className="h-full">
            <section aria-labelledby="subject-performance" className={`${panel} h-full`}>
              <h2 id="subject-performance" className={cardTitle}>
                Subject performance
              </h2>
              <p className={`m-0 mt-0.5 ${subtitle}`}>Your current performance across subjects</p>
              <div className="mt-1">
                {subjectRows.map((subject) => {
                  const info = band(subject.label);
                  if (!info) {
                    return (
                      <div key={subject.subjectId} className={subjectGrid}>
                        <span className="min-w-0 truncate text-[13px] text-[hsl(var(--foreground))]">
                          {subject.name}
                        </span>
                        <div
                          className="col-span-3 h-2 overflow-hidden rounded-full bg-[hsl(var(--muted))] sm:col-span-1"
                          role="progressbar"
                          aria-label={`${subject.name} accuracy`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={0}
                        >
                          <span className="block h-full rounded-full bg-[hsl(var(--muted-foreground))]" style={{ width: "0%" }} />
                        </div>
                        <span className="col-start-2 row-start-1 text-right text-[13px] text-[hsl(var(--foreground))] tabular sm:col-start-auto sm:row-start-auto">
                          0%
                        </span>
                        <span className="col-start-3 row-start-1 whitespace-nowrap rounded-md bg-[hsl(var(--muted))] px-1.5 py-0.5 text-center text-[11px] font-medium text-[hsl(var(--muted-foreground))] sm:col-start-auto sm:row-start-auto">
                          No tests yet
                        </span>
                      </div>
                    );
                  }
                  const percent = Math.min(100, Math.max(0, subject.averagePercent ?? 0));
                  return (
                    <div key={subject.subjectId} className={subjectGrid}>
                      <span className="min-w-0 truncate text-[13px] text-[hsl(var(--foreground))]">
                        {subject.name}
                      </span>
                      <div
                        className="col-span-3 h-2 overflow-hidden rounded-full bg-[hsl(var(--muted))] sm:col-span-1"
                        role="progressbar"
                        aria-label={`${subject.name} average score`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(percent)}
                      >
                        <span
                          className={`block h-full rounded-full ${info.bar}`}
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <span className="col-start-2 row-start-1 text-right text-[13px] text-[hsl(var(--foreground))] tabular sm:col-start-auto sm:row-start-auto">
                        {Math.round(percent)}%
                      </span>
                      <span
                        className={`col-start-3 row-start-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-center text-[11px] font-medium sm:col-start-auto sm:row-start-auto ${info.badge}`}
                      >
                        {info.text}
                      </span>
                    </div>
                  );
                })}
                {subjectRows.length === 0 && <p className={`m-0 mt-3 ${subtitle}`}>No subjects yet.</p>}
              </div>
            </section>
            </ScrollReveal>

            <ScrollReveal delay={80} className="h-full">
            <section aria-labelledby="focus-next" className={`${panel} h-full`}>
              <h2 id="focus-next" className={cardTitle}>
                Focus next
              </h2>
              <p className={`m-0 mt-0.5 ${subtitle}`}>Topics you need to study more</p>
              <ul className="mt-1 flex list-none flex-col p-0">
                {data.focusTopics.map((topic) => (
                  <li key={topic.topicKey} className="mt-2.5">
                    <div className="flex w-full items-center justify-between gap-3 rounded-lg border border-[hsl(var(--border))] bg-[hsl(var(--background))] px-3 py-2.5 text-left font-[inherit]">
                      <span className="min-w-0 truncate text-[13px] text-[hsl(var(--foreground))]">
                        {topic.topicName}
                      </span>
                      <span className="flex-shrink-0 whitespace-nowrap text-xs text-[hsl(var(--muted-foreground))]">
                        {topic.subjectName}
                      </span>
                    </div>
                  </li>
                ))}
                {data.focusTopics.length === 0 && (
                  <li className={`mt-3 ${subtitle}`}>No weak topics yet.</li>
                )}
              </ul>
            </section>
            </ScrollReveal>
          </div>

          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            <ScrollReveal delay={0} className="h-full">
            <section aria-labelledby="recent-tests" className={`${panel} flex flex-col h-full`}>
              <h2 id="recent-tests" className={cardTitle}>
                Recent tests
              </h2>
              <ul className="mt-1 flex flex-1 list-none flex-col p-0">
                {data.recentTests.map((test) => {
                  const info = band(test.label);
                  return (
                    <li
                      key={test.attemptId}
                      className="flex flex-wrap items-center justify-between gap-2 border-b border-[hsl(var(--border))] py-2.5 last:border-b-0 last:pb-0"
                    >
                      <span className="min-w-0 text-[13px] text-[hsl(var(--foreground))]">
                        {test.subjectName}{" "}
                        <span className="text-[hsl(var(--muted-foreground))] tabular">
                          · {formatManilaShortDate(test.completedAt)}
                        </span>
                      </span>
                      <span className={`flex-shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular ${
                        info ? info.badge : "bg-[hsl(var(--muted))] text-[hsl(var(--foreground))]"
                      }`}>
                        {Math.round(test.percent)}%{info ? ` · ${info.text}` : ""}
                      </span>
                    </li>
                  );
                })}
                {data.recentTests.length === 0 && (
                  <li className="flex flex-1 flex-col items-center justify-center text-center gap-3 py-6">
                    <span className={subtitle}>No mock tests completed yet</span>
                    <Link
                      href="/mock-test"
                      className="inline-flex items-center justify-center rounded-lg bg-[hsl(var(--primary))] px-4 py-2 text-[13px] font-semibold text-[hsl(var(--primary-foreground))] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--ring))]"
                    >
                      Start a mock test
                    </Link>
                  </li>
                )}
              </ul>
            </section>
            </ScrollReveal>

            <ScrollReveal delay={80} className="h-full">
            <section aria-labelledby="study-activity" className={`${panel} h-full`}>
              <h2 id="study-activity" className={cardTitle}>
                Study activity
              </h2>
              <p className={`m-0 mt-0.5 ${subtitle}`}>Tests and chat questions per day</p>
              <DashboardHeatmap days={data.study.heatmap} generatedAt={data.generatedAt} />
            </section>
            </ScrollReveal>
          </div>
        </>
      )}

      <ConfirmDialog
        open={discardTarget !== null}
        title="Discard attempt"
        message="Discard this unfinished Mock Test? Its answers are abandoned and a new attempt can be started."
        confirmLabel="Discard"
        danger
        busy={discardBusy}
        onConfirm={() => void handleConfirmDiscard()}
        onCancel={() => setDiscardTarget(null)}
      />
    </div>
  );
}
