"use client";

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useSettings } from "@/lib/settings-context";

export type ResolvedLanguage = "en" | "fil";

/** "auto" follows the browser: Filipino/Tagalog -> Filipino, otherwise English. */
export function resolveLanguage(language: string, browserLanguage?: string): ResolvedLanguage {
  if (language === "fil") return "fil";
  if (language !== "auto") return "en";
  const browser = (browserLanguage ?? (typeof navigator !== "undefined" ? navigator.language : "en")).toLowerCase();
  return browser.startsWith("fil") || browser.startsWith("tl") ? "fil" : "en";
}

const FIL: Record<string, string> = {
  Settings: "Mga Setting",
  General: "Pangkalahatan",
  Appearance: "Hitsura",
  Notifications: "Mga Notification",
  Voice: "Boses",
  Storage: "Storage",
  Personalization: "Personalization",
  "Quarantined Questions": "Mga Quarantined na Tanong",
  Back: "Bumalik",
  "Back to app": "Bumalik sa app",
  "Back to settings": "Bumalik sa mga setting",
  "Search settings": "Mag-search sa mga setting",
  "Search languages": "Mag-search ng wika",
  "No results": "Walang resulta",
  Personal: "Personal",
  "App language": "Wika ng app",
  "Choose the language used in menus and controls.": "Piliin ang wikang gagamitin sa mga menu at control.",
  "Auto detect": "Awtomatikong tukuyin",
  English: "English",
  Filipino: "Filipino",
  Dashboard: "Dashboard",
  Subjects: "Mga Subject",
  "Mock Test": "Mock Test",
  Search: "Mag-search",
  New: "Bago",
  Recents: "Kamakailan",
  All: "Lahat",
  Pinned: "Naka-pin",
  "No pinned sessions": "Walang naka-pin na session",
  "Sign out": "Mag-log out",
  "Responses": "Mga Tugon",
  "Tasks": "Mga Gawain",
  "Usage": "Paggamit",
  "Get notified when YaniMed finishes a request that takes time, such as research or AI-generated explanations.": "Makatanggap ng notification kapag natapos ng YaniMed ang isang request na nangangailangan ng oras, tulad ng research o AI-generated na paliwanag.",
  "Get notified when tasks you've created have important status updates, such as when they start, finish, or fail.": "Makatanggap ng notification kapag ang mga gawaing ginawa mo ay may mahalagang update, tulad ng pagsisimula, pagtatapos, o pagkabigo.",
  "Get notified when your YaniMed usage limit is reached or resets.": "Makatanggap ng notification kapag naabot o na-reset ang limitasyon ng paggamit mo sa YaniMed.",
  "Manage storage": "Pamahalaan ang storage",
  "Manage your storage to free up space": "Pamahalaan ang storage para magbakante ng espasyo",
  Files: "Mga File",
  "Search files": "Mag-search ng file",
  Download: "I-download",
  Delete: "Burahin",
  Cancel: "Kanselahin",
  "Select all visible files": "Piliin lahat ng nakikitang file",
  Name: "Pangalan",
  Modified: "Binago",
  Size: "Laki",
  "Enable memory": "Paganahin ang memorya",
  "Custom instructions": "Mga custom na tagubilin",
  "Reference record history": "Gamitin ang kasaysayan ng mga tala",
  "YaniMed Voice": "Boses ng YaniMed",
  "Connector search": "Paghahanap sa connector",
  Save: "I-save",
  Add: "Idagdag",
  Edit: "I-edit",
  Capabilities: "Mga Kakayahan",
  "Library search": "Paghahanap sa library",
  YaniMed: "YaniMed",
  "Choose the voice used for spoken answers and read aloud.": "Piliin ang boses para sa sinasabing sagot at read aloud.",
  Preview: "Pakinggan",
  "Previewing…": "Pinapakinggan…",
  Language: "Wika",
  "Used for voice recognition and spoken answers.": "Ginagamit para sa pagkilala ng boses at sinasabing sagot.",
  "Enable Dictation": "Paganahin ang dictation",
  "Show the microphone button in the chat composer.": "Ipakita ang microphone button sa chat composer.",
  "Recent recordings": "Mga kamakailang recording",
  "Your last 20 recordings are saved on this device.": "Ang huling 20 recording ay naka-save sa device na ito.",
  "No recordings yet.": "Wala pang recording.",
  Rename: "Palitan ang pangalan",
  Pause: "I-pause",
  Play: "I-play",
  "View transcript": "Tingnan ang transcript",
  Unsave: "Alisin sa saved",
};

interface I18nContextValue {
  language: ResolvedLanguage;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const FALLBACK: I18nContextValue = { language: "en", t: (key) => key };

export function useI18n(): I18nContextValue {
  return useContext(I18nContext) ?? FALLBACK;
}

const subscribeNoop = () => () => {};
function getBrowserLanguage(): string {
  return typeof navigator === "undefined" ? "en" : navigator.language;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const browserLanguage = useSyncExternalStore(subscribeNoop, getBrowserLanguage, () => "en");
  const language = useMemo(
    () => resolveLanguage(settings.language, browserLanguage),
    [settings.language, browserLanguage],
  );

  const t = useCallback(
    (key: string) => (language === "fil" ? (FIL[key] ?? key) : key),
    [language],
  );

  const value = useMemo(() => ({ language, t }), [language, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
