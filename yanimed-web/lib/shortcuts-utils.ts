export type Scope = "general" | "chat" | "exam";

export interface ShortcutSpec {
  id: string;
  label: string;
  scope: Scope;
  keys: string[];
  allowInEditable?: boolean;
  bareKey?: boolean;
  choiceControl?: boolean;
}

export interface KeyState {
  key: string;
  code?: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

interface NavigatorWithUaData extends Navigator {
  userAgentData?: { platform?: string };
}

export function isMac(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as NavigatorWithUaData;
  const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
  return /mac/i.test(platform);
}

const CODE_TO_KEY: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

export function keyName(event: KeyState): string {
  const { key, code } = event;
  if (typeof key === "string" && /^[a-zA-Z0-9]$/.test(key)) {
    return key.toLowerCase();
  }
  if (code && /^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (code && /^Digit[0-9]$/.test(code)) return code.slice(5);
  if (code && CODE_TO_KEY[code]) return CODE_TO_KEY[code];
  if (key.length === 1) return key.toLowerCase();
  return key.toLowerCase();
}

export function parseCombo(combo: string): KeyState {
  const parts = combo.split("+");
  const key = parts[parts.length - 1].toLowerCase();
  return {
    key,
    mod: parts.includes("mod"),
    shift: parts.includes("Shift"),
    alt: parts.includes("Alt"),
  };
}

export function matches(event: KeyState, combo: string, mac = isMac()): boolean {
  const spec = parseCombo(combo);
  const name = keyName(event);
  if (name !== spec.key) return false;
  if (Boolean(spec.mod) !== Boolean(event.mod)) return false;
  if (Boolean(spec.shift) !== Boolean(event.shift)) return false;
  if (Boolean(spec.alt) !== Boolean(event.alt)) return false;
  if (spec.mod && mac && event.code === "ControlLeft") return false;
  if (spec.mod && mac && event.code === "ControlRight") return false;
  return true;
}

export function eventToState(event: KeyboardEvent): KeyState {
  return {
    key: event.key,
    code: event.code,
    mod: isMac() ? event.metaKey : event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
  };
}
