"use client";

import type { ReactNode } from "react";
import { SHORTCUTS_BY_SCOPE } from "@/lib/shortcuts-registry";
import { isMac } from "@/lib/shortcuts-utils";

interface ShortcutsHelpModalProps {
  open: boolean;
  onClose: () => void;
}

function displayCombo(combo: string, mac: boolean): string {
  const separator = mac ? " " : "+";
  return combo
    .split("+")
    .map((part) => (part === "mod" ? (mac ? "⌘" : "Ctrl") : part))
    .join(separator);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="shortcuts-help__section">
      <h2 className="shortcuts-help__heading">{title}</h2>
      <ul className="shortcuts-help__list">
        {children}
      </ul>
    </section>
  );
}

export function ShortcutsHelpModal({ open, onClose }: ShortcutsHelpModalProps) {
  if (!open) return null;
  const mac = isMac();

  return (
    <div className="shortcuts-help__overlay" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="shortcuts-help bg-[#FDE4F1] dark:bg-neutral-950"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="shortcuts-help__header">
          <h2 className="shortcuts-help__title">Keyboard shortcuts</h2>
          <button type="button" className="shortcuts-help__close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="shortcuts-help__body">
          {(["general", "chat", "exam"] as const).map((scope) => {
            const items = SHORTCUTS_BY_SCOPE[scope];
            if (!items?.length) return null;
            return (
              <Section key={scope} title={scope[0].toUpperCase() + scope.slice(1)}>
                {items.map((shortcut) => (
                  <li key={shortcut.id} className="shortcuts-help__row">
                    <span>{shortcut.label}</span>
                    <span className="shortcuts-help__keys">
                      {shortcut.keys.map((combo) => (
                        <kbd key={combo} className="shortcuts-help__key">
                          {displayCombo(combo, mac)}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </Section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
