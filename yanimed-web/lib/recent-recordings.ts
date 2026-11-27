export const MAX_RECENT_RECORDINGS = 20;

const DB_NAME = "yanimed-voice";
const STORE = "recent-recordings";
const DB_VERSION = 1;

export interface RecentRecording {
  id: string;
  title: string;
  blob: Blob;
  createdAt: string;
  duration: string;
  transcript: string | null;
  saved: boolean;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function generatedTitle(transcript: string | null, date: Date): string {
  const text = transcript?.trim().replace(/\s+/g, " ").slice(0, 42);
  if (text) return text.length < transcript!.trim().length ? `${text}…` : text;
  return `Recording ${date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

/** Oldest non-saved recordings to remove once the 20-item cap is exceeded. */
export function recordingsToEvict<T extends { id: string; saved: boolean }>(
  items: T[],
): string[] {
  if (items.length <= MAX_RECENT_RECORDINGS) return [];
  let excess = items.length - MAX_RECENT_RECORDINGS;
  const ids: string[] = [];
  for (let index = items.length - 1; index >= 0 && excess > 0; index -= 1) {
    if (!items[index].saved) {
      ids.push(items[index].id);
      excess -= 1;
    }
  }
  return ids;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = work(transaction.objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => db.close();
        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };
      }),
  );
}

function byNewest(a: RecentRecording, b: RecentRecording): number {
  return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
}

export async function addRecording(recording: RecentRecording): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const existing = await listAllRecordings();
  const evict = recordingsToEvict([recording, ...existing]);
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);
    for (const id of evict) store.delete(id);
    store.put(recording);
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };
  });
}

async function listAllRecordings(): Promise<RecentRecording[]> {
  if (typeof indexedDB === "undefined") return [];
  const all = await run<RecentRecording[]>("readonly", (store) => store.getAll());
  return all.sort(byNewest);
}

export async function listRecordings(): Promise<RecentRecording[]> {
  return (await listAllRecordings()).slice(0, MAX_RECENT_RECORDINGS);
}

export async function updateRecording(
  id: string,
  patch: Partial<Pick<RecentRecording, "title" | "saved" | "transcript">>,
): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const current = await run<RecentRecording | undefined>("readonly", (store) => store.get(id));
  if (!current) return;
  await run("readwrite", (store) => store.put({ ...current, ...patch, id }));
}

export async function deleteRecording(id: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await run("readwrite", (store) => store.delete(id));
}
