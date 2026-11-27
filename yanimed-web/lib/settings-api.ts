import { fetchWithAuth } from "@/lib/api";

export type AppLanguage = string;

export interface UserSettings {
  userId: string;
  language: AppLanguage;
  notifyResponses: boolean;
  notifyTasks: boolean;
  notifyUsage: boolean;
  enableMemory: boolean;
  customInstructions: string | null;
  referenceRecordHistory: boolean;
  yanimedVoice: boolean;
  librarySearch: boolean;
  connectorSearch: boolean;
  memoryNotes: string | null;
  voiceId: string;
  voiceLanguage: string;
  enableDictation: boolean;
  updatedAt: string;
}

export type SettingsPatch = Partial<Omit<UserSettings, "userId" | "updatedAt">>;

export const DEFAULT_SETTINGS: UserSettings = {
  userId: "",
  language: "auto",
  notifyResponses: true,
  notifyTasks: true,
  notifyUsage: true,
  enableMemory: true,
  customInstructions: null,
  referenceRecordHistory: true,
  yanimedVoice: true,
  librarySearch: true,
  connectorSearch: false,
  memoryNotes: null,
  voiceId: "breeze",
  voiceLanguage: "auto",
  enableDictation: true,
  updatedAt: "",
};

export interface StorageFile {
  id: string;
  name: string;
  subjectId: string;
  subjectName: string;
  sizeBytes: number;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface StorageOverview {
  usedBytes: number;
  limitBytes: number;
  remainingBytes: number;
  files: StorageFile[];
}

async function apiJson<T>(path: string, init?: RequestInit, fallback?: T): Promise<T> {
  const response = await fetchWithAuth(path, init);
  if (!response.ok) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Request failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export function getSettings(): Promise<UserSettings> {
  return apiJson<UserSettings>("/settings");
}

export function patchSettings(patch: SettingsPatch): Promise<UserSettings> {
  return apiJson<UserSettings>("/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
}

export function getStorageOverview(): Promise<StorageOverview> {
  return apiJson<StorageOverview>("/storage/overview");
}

export function deleteStorageFiles(documentIds: string[]): Promise<StorageOverview> {
  return apiJson<StorageOverview>("/storage/files/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documentIds }),
  });
}
