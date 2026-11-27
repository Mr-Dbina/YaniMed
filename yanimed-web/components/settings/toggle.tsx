"use client";

import { useState } from "react";

interface ToggleProps {
  label: string;
  defaultChecked?: boolean;
  checked?: boolean;
  onChange?: (next: boolean) => void;
  /** Kept for compatibility; every variant renders pink when checked. */
  variant?: "green" | "dark" | "pink";
  disabled?: boolean;
}

/** Accessible on/off switch. Space and Enter both toggle via the native button. */
export function Toggle({
  label,
  defaultChecked = false,
  checked,
  onChange,
  variant = "pink",
  disabled = false,
}: ToggleProps) {
  const [internal, setInternal] = useState(defaultChecked);
  const on = checked ?? internal;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        const next = !on;
        if (checked === undefined) setInternal(next);
        onChange?.(next);
      }}
      className={`setting-toggle setting-toggle--${variant}${on ? " setting-toggle--on" : ""}`}
    >
      <span className="setting-toggle__knob" />
    </button>
  );
}
