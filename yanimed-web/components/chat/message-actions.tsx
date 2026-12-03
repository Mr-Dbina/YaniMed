"use client";

import type { ReactNode } from "react";

export type MessageRole = "user" | "assistant";

export type ActionVisibility = "hover" | "always";

export type ActionAlign = "start" | "end";

export interface MessageAction {
  id: string;
  label: string;
  icon: ReactNode;
  onClick: () => void;
  /** Renders the pressed state and swaps the tooltip to activeLabel. */
  active?: boolean;
  disabled?: boolean;
  /** Tooltip shown while active, e.g. "Copied". Falls back to label. */
  activeLabel?: string;
}

interface MessageActionsProps {
  actions: MessageAction[];
  visibility: ActionVisibility;
  align?: ActionAlign;
  /** Relative timestamp rendered with the actions; hidden with them on hover rows. */
  timestamp?: string;
  exactTime?: string | null;
  timestampFirst?: boolean;
}

/**
 * Visibility is done with opacity instead of conditional rendering so the row
 * always occupies its slot: hovering never reflows the message list, and the
 * buttons stay in the tab order for keyboard users.
 */
export function MessageActions({
  actions,
  visibility,
  align = "start",
  timestamp,
  exactTime,
  timestampFirst = false,
}: MessageActionsProps) {
  const hidden =
    visibility === "hover"
      ? "opacity-0 pointer-events-none group-hover/message:opacity-100 group-hover/message:pointer-events-auto group-focus-within/message:opacity-100 group-focus-within/message:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto"
      : "opacity-100";

  return (
    <div
      className={`message-actions flex items-center gap-1 pt-1.5 ${align === "end" ? "justify-end" : "justify-start"} ${hidden} transition-opacity duration-150`}
    >
      {timestampFirst && timestamp && (
        <span className="inline-flex px-1 text-xs text-slate-400 tabular-nums dark:text-slate-500" title={exactTime ?? undefined}>
          {timestamp}
        </span>
      )}
      {actions.map((action) => (
        <span key={action.id} className="group/action relative inline-flex">
          <button
            type="button"
            aria-label={action.label}
            aria-pressed={action.active ?? undefined}
            disabled={action.disabled}
            onClick={action.onClick}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${
              action.active ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100" : ""
            }`}
          >
            {action.icon}
          </button>
          <span
            role="tooltip"
            className={`message-actions__tooltip pointer-events-none absolute bottom-full z-10 mb-1 rounded bg-neutral-900 px-1.5 py-0.5 text-[11px] leading-tight text-neutral-50 opacity-0 transition-opacity group-hover/action:opacity-100 group-focus-within/action:opacity-100 dark:bg-neutral-100 dark:text-neutral-900 ${align === "end" ? "right-0" : "left-0"}`}
          >
            {action.active && action.activeLabel ? action.activeLabel : action.label}
          </span>
        </span>
      ))}
      {!timestampFirst && timestamp && (
        <span className="inline-flex px-1 text-xs text-slate-400 tabular-nums dark:text-slate-500" title={exactTime ?? undefined}>
          {timestamp}
        </span>
      )}
    </div>
  );
}
