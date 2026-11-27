"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import { isMockTestEnabled } from "@/lib/mock-test-flag";
import {
  DEFAULT_SETTINGS,
  getSettings,
  patchSettings,
  type SettingsPatch,
  type UserSettings,
} from "@/lib/settings-api";

export const LAST_NON_SETTINGS_PATH_KEY = "yanimed:lastNonSettingsPath";
const LANGUAGE_KEY = "yanimed:language";
export const SETTINGS_CACHE_KEY = "yanimed:settings-cache";

export function defaultReturnPath(): string {
  return isMockTestEnabled() ? "/dashboard" : "/subjects";
}

/** Tracks the page to leave Settings for, without a history stack. */
export function rememberNonSettingsPath(pathname: string): void {
  if (typeof window === "undefined" || pathname.startsWith("/settings")) return;
  try {
    window.sessionStorage.setItem(LAST_NON_SETTINGS_PATH_KEY, pathname);
  } catch {
    // sessionStorage can be disabled; the fallback path still works.
  }
}

export function getLastNonSettingsPath(): string {
  if (typeof window === "undefined") return defaultReturnPath();
  try {
    return window.sessionStorage.getItem(LAST_NON_SETTINGS_PATH_KEY) || defaultReturnPath();
  } catch {
    return defaultReturnPath();
  }
}

function readCachedSettings(): UserSettings | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    if (!parsed || typeof parsed !== "object" || typeof parsed.userId !== "string") {
      return null;
    }
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return null;
  }
}

function persist(next: UserSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Local storage is an offline mirror only.
  }
}

// Hydrated before the first client render, so cached settings paint instantly.
// getServerSnapshot still returns DEFAULT_SETTINGS, keeping hydration stable.
let snapshot: UserSettings = readCachedSettings() ?? DEFAULT_SETTINGS;
let loaded = false;
const listeners = new Set<() => void>();

function publish(next: UserSettings): void {
  snapshot = next;
  persist(next);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot(): UserSettings {
  return snapshot;
}

function getServerSnapshot(): UserSettings {
  return DEFAULT_SETTINGS;
}

function ensureLoaded(): void {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  void getSettings()
    .then(next => {
      publish(next);
      try {
        window.localStorage.setItem(LANGUAGE_KEY, next.language);
      } catch {
        // Local storage is an offline mirror only.
      }
    })
    .catch(() => undefined);
}

interface SettingsContextValue {
  settings: UserSettings;
  ready: boolean;
  update: (patch: SettingsPatch) => Promise<UserSettings>;
  refresh: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (value) return value;
  return {
    settings: DEFAULT_SETTINGS,
    ready: false,
    update: async () => DEFAULT_SETTINGS,
    refresh: async () => undefined,
  };
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  ensureLoaded();
  const settings = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const update = useCallback(async (patch: SettingsPatch) => {
    const next = await patchSettings(patch);
    publish(next);
    try {
      window.localStorage.setItem(LANGUAGE_KEY, next.language);
    } catch {
      // Ignore storage failures.
    }
    return next;
  }, []);

  const refresh = useCallback(async () => {
    const next = await getSettings();
    publish(next);
  }, []);

  const value = useMemo(
    () => ({ settings, ready: settings !== DEFAULT_SETTINGS, update, refresh }),
    [settings, update, refresh],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
