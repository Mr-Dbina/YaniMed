import {
  ChevronDown,
  ChevronRight,
  CircleQuestionMark,
  ClipboardCheck,
  Play,
  Trash,
} from "lucide-react";
import type { DashboardUnfinished } from "@/lib/dashboard-api";

interface DashboardUnfinishedProps {
  items: DashboardUnfinished[];
  busy: boolean;
  error: string | null;
  onResume: (item: DashboardUnfinished) => void;
  onDiscard: (item: DashboardUnfinished) => void;
  resumeBusy?: boolean;
  resumeFailedAttemptId?: string | null;
  onRetryResume?: (item: DashboardUnfinished) => void;
}

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--ring))]";

const primaryButton = `inline-flex items-center justify-center gap-2 rounded-full bg-[hsl(var(--primary))] px-5 py-2.5 text-[13px] font-semibold text-[hsl(var(--primary-foreground))] shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 dark:shadow-none ${focusRing}`;

const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-full border border-[hsl(var(--border))] bg-[hsl(var(--card))] px-5 py-2.5 text-[13px] font-medium text-[hsl(var(--foreground))] hover:bg-[hsl(var(--muted))] disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`;

function ageLabel(ageDays: number): string {
  if (ageDays <= 0) return "today";
  return `${ageDays} ${ageDays === 1 ? "day" : "days"} ago`;
}

function Progress({ answered, total }: { answered: number; total: number }) {
  const percent =
    total > 0 ? Math.min(100, Math.max(0, Math.round((answered / total) * 100))) : 0;
  return (
    <div
      className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[hsl(var(--primary-tint))] dark:bg-[hsl(var(--primary))] dark:opacity-25"
      role="progressbar"
      aria-label="Questions completed"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={answered}
    >
      <span
        className="block h-full rounded-full bg-[hsl(var(--primary))]"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function OverFourteenFlag() {
  return (
    <span className="inline-flex items-center rounded-md bg-[hsl(var(--danger-soft))] px-1.5 py-0.5 text-[11px] font-medium text-[hsl(var(--destructive))]">
      Over 14 days
    </span>
  );
}

function Actions({
  item,
  busy,
  resumeBusy,
  onResume,
  onDiscard,
}: {
  item: DashboardUnfinished;
  busy: boolean;
  resumeBusy: boolean;
  onResume: (item: DashboardUnfinished) => void;
  onDiscard: (item: DashboardUnfinished) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        className={primaryButton}
        disabled={busy || resumeBusy}
        aria-busy={resumeBusy || undefined}
        aria-label={`Resume ${item.subjectName} mock test`}
        onClick={() => onResume(item)}
      >
        <Play size={15} strokeWidth={2.25} fill="currentColor" aria-hidden="true" />
        {resumeBusy ? "Resuming…" : "Resume"}
      </button>
      <button
        type="button"
        className={secondaryButton}
        disabled={busy}
        aria-label={`Discard ${item.subjectName} mock test attempt`}
        onClick={() => onDiscard(item)}
      >
        <Trash size={15} strokeWidth={1.75} aria-hidden="true" />
        Discard
      </button>
    </div>
  );
}

function CardBody({
  item,
  busy,
  resumeBusy,
  resumeFailed,
  onResume,
  onDiscard,
  onRetryResume,
}: {
  item: DashboardUnfinished;
  busy: boolean;
  resumeBusy: boolean;
  resumeFailed: boolean;
  onResume: (item: DashboardUnfinished) => void;
  onDiscard: (item: DashboardUnfinished) => void;
  onRetryResume?: (item: DashboardUnfinished) => void;
}) {
  return (
    <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
      <div className="flex shrink-0 items-center gap-4">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-[hsl(var(--primary-soft))] text-[hsl(var(--primary))] dark:bg-[hsl(var(--primary))] dark:text-[hsl(var(--primary-foreground))]">
          <ClipboardCheck size={26} strokeWidth={2} aria-hidden="true" />
        </span>
        <span
          className="hidden h-16 w-px bg-[hsl(var(--primary))] opacity-25 sm:block"
          aria-hidden="true"
        />
      </div>

      <div className="min-w-0 flex-1">
        <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--primary-soft))] px-2.5 py-1 text-[12px] font-medium text-[hsl(var(--primary))] dark:bg-[hsl(var(--primary))] dark:text-[hsl(var(--primary-foreground))]">
          Continue answering
          <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
        </span>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <p className="m-0 text-[26px] font-bold leading-tight text-[hsl(var(--foreground))]">
            {item.subjectName}
          </p>
          {item.overFourteenDays && <OverFourteenFlag />}
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-[hsl(var(--foreground))] dark:text-[hsl(var(--muted-foreground))]">
          <CircleQuestionMark size={15} strokeWidth={1.75} aria-hidden="true" />
          {item.answered} of {item.total} questions completed
        </p>
        <Progress answered={item.answered} total={item.total} />
        {resumeFailed && onRetryResume && (
          <button
            type="button"
            className={`mt-2 text-[13px] font-semibold text-[hsl(var(--destructive))] underline ${focusRing}`}
            onClick={() => onRetryResume(item)}
          >
            Retry resume
          </button>
        )}
      </div>

      <div className="shrink-0 sm:pl-2">
        <Actions
          item={item}
          busy={busy}
          resumeBusy={resumeBusy}
          onResume={onResume}
          onDiscard={onDiscard}
        />
      </div>
    </div>
  );
}

export function DashboardUnfinishedTests({
  items,
  busy,
  error,
  onResume,
  onDiscard,
  resumeBusy = false,
  resumeFailedAttemptId = null,
  onRetryResume,
}: DashboardUnfinishedProps) {
  const first = items[0];
  const rest = items.slice(1);

  return (
    <section
      aria-labelledby="continue-answering"
      className="relative overflow-hidden rounded-2xl border border-[hsl(var(--primary))] bg-[linear-gradient(120deg,hsl(var(--primary-soft)),hsl(var(--primary-tint)))] p-5 shadow-sm dark:shadow-none"
    >
      <span
        className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-[hsl(var(--primary))] opacity-[0.07] dark:opacity-10"
        aria-hidden="true"
      />
      <div className="relative">
        <h2 id="continue-answering" className="sr-only">
          Continue answering
        </h2>
        <CardBody
          item={first}
          busy={busy}
          resumeBusy={resumeBusy && resumeFailedAttemptId !== first.attemptId}
          resumeFailed={resumeFailedAttemptId === first.attemptId}
          onResume={onResume}
          onDiscard={onDiscard}
          onRetryResume={onRetryResume}
        />
      </div>

      {error && (
        <p role="alert" className="relative mt-3 text-[13px] text-[hsl(var(--destructive))]">
          {error}
        </p>
      )}

      {rest.length > 0 && (
        <details className="group relative mt-4 border-t border-[hsl(var(--primary))] pt-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-medium text-[hsl(var(--primary))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--ring))] [&::-webkit-details-marker]:hidden">
            <span>
              +{rest.length} more unfinished {rest.length === 1 ? "test" : "tests"}
            </span>
            <ChevronDown
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              className="transition-transform group-open:rotate-180"
            />
          </summary>
          <ul className="mt-2 flex list-none flex-col gap-2 p-0">
            {rest.map((item) => (
              <li
                key={item.attemptId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[hsl(var(--card))] px-3 py-3"
              >
                <div className="min-w-0">
                  <p className="m-0 flex flex-wrap items-center gap-1.5 text-[13px]">
                    <span className="font-semibold text-[hsl(var(--foreground))]">
                      {item.subjectName}
                    </span>
                    <span className="text-[hsl(var(--muted-foreground))]">
                      · {item.answered} of {item.total} · {ageLabel(item.ageDays)}
                    </span>
                    {item.overFourteenDays && <OverFourteenFlag />}
                  </p>
                </div>
                <Actions
                  item={item}
                  busy={busy}
                  resumeBusy={resumeBusy && resumeFailedAttemptId !== item.attemptId}
                  onResume={onResume}
                  onDiscard={onDiscard}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
