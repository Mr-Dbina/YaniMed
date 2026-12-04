"use client";

import { useEffect, useState } from "react";

const DEFAULT_PHRASES = [
  "Reading your question",
  "Searching your documents",
  "Reviewing the relevant pages",
  "Putting the answer together",
];

type Props = {
  phrases?: string[];
  intervalMs?: number;
  className?: string;
};

export function advanceThinkingIndex(index: number, phraseCount: number): number {
  if (phraseCount < 2) return 0;
  return Math.min(index + 1, phraseCount - 1);
}

export function ThinkingIndicator({
  phrases = DEFAULT_PHRASES,
  intervalMs = 2600,
  className = "",
}: Props) {
  const [index, setIndex] = useState(0);
  const [lastPhrases, setLastPhrases] = useState(phrases);
  if (phrases !== lastPhrases) {
    setLastPhrases(phrases);
    setIndex(0);
  }
  const phrase = phrases[index] ?? phrases[0] ?? "";

  useEffect(() => {
    if (phrases.length < 2) return;
    const id = window.setInterval(
      () => setIndex((current) => advanceThinkingIndex(current, phrases.length)),
      intervalMs,
    );
    return () => window.clearInterval(id);
  }, [phrases, intervalMs]);

  return (
    <div
      className={`thinking ${className}`}
      role="status"
      aria-live="polite"
      aria-label="AI is thinking"
    >
      <span className="thinking__dots" aria-hidden="true">
        <i /><i /><i /><i />
      </span>
      <span key={index} className="thinking__text">
        {phrase}
      </span>
    </div>
  );
}
