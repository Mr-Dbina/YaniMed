import type { ChatMessage } from "@/lib/types";

// The backend has no route that returns a chat's messages, so threads are kept
// here until one exists. Sessions are keyed by session id and grouped by the
// backend subject id, which survives local re-merges.
const DATABASE = "yanimed-chat-threads";
const LEGACY_STORE = "threads";
const SESSION_STORE = "sessions";
export const CHAT_UPDATED_EVENT = "yanimed:chat-changed";
export const CHAT_SESSIONS_UPDATED_EVENT = "yanimed:sessions-updated";
const CHAT_LOCAL_STORAGE_PREFIXES = ["yanimed:chat", "yanimed:thread"];

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LEGACY_STORE)) {
        db.createObjectStore(LEGACY_STORE, { keyPath: "subjectId" });
      }
      if (!db.objectStoreNames.contains(SESSION_STORE)) {
        const store = db.createObjectStore(SESSION_STORE, { keyPath: "id" });
        store.createIndex("subjectId", "subjectId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Chat storage could not be opened."));
    request.onblocked = () =>
      reject(new Error("Close other YaniMed tabs and retry browser storage."));
  });
}

export interface ChatThread {
  subjectId: string;
  chatId?: string;
  messages: ChatMessage[];
}

export interface ChatSession {
  id: string;
  subjectId: string;
  chatId?: string;
  title: string;
  messages: ChatMessage[];
  pinned: boolean;
  updatedAt: number;
}

export interface ChatSearchHit {
  subjectId: string;
  sessionId: string;
  messageId: string;
  role: ChatMessage["role"];
  content: string;
  updatedAt: number;
}

export function searchMessages(sessions: ChatSession[], query: string): ChatSearchHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return sessions.flatMap((session) =>
    session.messages
      .filter((message) => message.role === "user" || message.role === "assistant")
      .filter((message) => message.content.toLowerCase().includes(needle))
      .map((message) => ({
        subjectId: session.subjectId,
        sessionId: session.id,
        messageId: message.id,
        role: message.role,
        content: message.content,
        updatedAt: session.updatedAt,
      })),
  ).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function sessionTitle(messages: ChatMessage[]): string {
  const first = messages.find((message) => message.role === "user");
  if (!first) return "New chat";
  const oneLine = first.content.trim().replace(/\s+/g, " ");
  return oneLine.length > 60 ? `${oneLine.slice(0, 60)}…` : oneLine;
}

export function userPrompts(messages: ChatMessage[]): ChatMessage[] {
  return messages.filter((message) => message.role === "user");
}

export function hasUserPrompt(session: ChatSession | null | undefined): boolean {
  return Boolean(session?.messages.some((message) =>
    message.role === "user" && message.content.trim().length > 0,
  ));
}

export function isEmptySession(session: ChatSession | null | undefined): boolean {
  return !hasUserPrompt(session);
}

export function sortSessions(sessions: ChatSession[]): ChatSession[] {
  return [...sessions].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export function recentsForSubject(
  sessions: ChatSession[],
  subjectKeys: string[],
  pinnedOnly = false,
): ChatSession[] {
  const keys = new Set(subjectKeys);
  if (keys.size === 0) return [];
  return sortSessions(sessions.filter((session) =>
    keys.has(session.subjectId) && hasUserPrompt(session) && (!pinnedOnly || session.pinned),
  ));
}

export function resolveActiveSession(
  sessions: ChatSession[],
  subjectId: string,
  requestedSessionId: string | null,
): ChatSession | null {
  if (requestedSessionId) {
    return sessions.find((session) =>
      session.id === requestedSessionId && session.subjectId === subjectId,
    ) ?? null;
  }
  return null;
}

function requestToPromise<T>(request: IDBRequest<T>, db: IDBDatabase): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Saved chat could not be read."));
    request.transaction!.oncomplete = () => db.close();
    request.transaction!.onabort = request.transaction!.onerror = () => {
      db.close();
      reject(new Error("Saved chat could not be read."));
    };
  });
}

function transactionDone(tx: IDBTransaction, db: IDBDatabase, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onabort = tx.onerror = () => {
      db.close();
      reject(new Error(message));
    };
  });
}

function toSession(thread: ChatThread, index: number): ChatSession {
  return {
    id: `legacy:${thread.subjectId}:${index}`,
    subjectId: thread.subjectId,
    ...(thread.chatId ? { chatId: thread.chatId } : {}),
    title: sessionTitle(thread.messages),
    messages: thread.messages,
    pinned: false,
    updatedAt: index,
  };
}

async function migrateLegacySessions(db: IDBDatabase): Promise<void> {
  const legacy = await new Promise<ChatThread[]>((resolve, reject) => {
    const tx = db.transaction(LEGACY_STORE, "readonly");
    const request = tx.objectStore(LEGACY_STORE).getAll();
    tx.oncomplete = () => resolve((request.result as ChatThread[]) ?? []);
    tx.onerror = () => reject(new Error("Saved chats could not be read."));
  });
  if (legacy.length === 0) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([SESSION_STORE, LEGACY_STORE], "readwrite");
    const store = tx.objectStore(SESSION_STORE);
    for (const [index, thread] of legacy.entries()) {
      const session = toSession(thread, index);
      if (!hasUserPrompt(session)) {
        store.delete(session.id);
        continue;
      }
      store.put(session);
    }
    tx.objectStore(LEGACY_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new Error("Saved chats could not be migrated."));
  });
}

export async function loadSessions(subjectId?: string): Promise<ChatSession[]> {
  const db = await openDatabase();
  await migrateLegacySessions(db);
  const tx = db.transaction(SESSION_STORE, "readonly");
  const store = tx.objectStore(SESSION_STORE);
  const request = subjectId
    ? store.index("subjectId").getAll(subjectId)
    : store.getAll();
  const sessions = await requestToPromise(request as IDBRequest<ChatSession[]>, db);
  const valid = sessions.filter(hasUserPrompt);
  if (valid.length === sessions.length) return sessions;
  const cleanup = await openDatabase();
  const cleanupTx = cleanup.transaction(SESSION_STORE, "readwrite");
  for (const session of sessions) {
    if (!hasUserPrompt(session)) cleanupTx.objectStore(SESSION_STORE).delete(session.id);
  }
  await transactionDone(cleanupTx, cleanup, "Could not clear empty chats.");
  return valid;
}

export async function saveSession(session: ChatSession): Promise<void> {
  if (!hasUserPrompt(session)) {
    if (session.id) await deleteSessionById(session.id).catch(() => undefined);
    return;
  }
  const db = await openDatabase();
  const tx = db.transaction(SESSION_STORE, "readwrite");
  tx.objectStore(SESSION_STORE).put(session);
  await transactionDone(tx, db, "Could not save the chat in this browser.");
}

export async function deleteSessionById(sessionId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(SESSION_STORE, "readwrite");
  tx.objectStore(SESSION_STORE).delete(sessionId);
  await transactionDone(tx, db, "Could not delete the chat.");
}

export async function patchSession(
  sessionId: string,
  patch: Partial<Pick<ChatSession, "title" | "pinned">>,
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(SESSION_STORE, "readwrite");
  const store = tx.objectStore(SESSION_STORE);
  const request = store.get(sessionId);
  const done = transactionDone(tx, db, "Could not update the chat.");
  const session = await new Promise<ChatSession | undefined>((resolve) => {
    request.onsuccess = () => resolve(request.result as ChatSession | undefined);
  });
  if (session) store.put({ ...session, ...patch });
  await done;
}

export async function deleteChatThread(subjectId: string): Promise<void> {
  const sessions = await loadSessions(subjectId);
  const db = await openDatabase();
  const tx = db.transaction(SESSION_STORE, "readwrite");
  for (const session of sessions) {
    tx.objectStore(SESSION_STORE).delete(session.id);
  }
  await transactionDone(tx, db, "Could not clear the saved chat.");
}

export async function loadChatThread(subjectId: string): Promise<ChatThread | null> {
  const sessions = await loadSessions(subjectId);
  const session = sortSessions(sessions)[0];
  if (!session) return null;
  return {
    subjectId: session.subjectId,
    ...(session.chatId ? { chatId: session.chatId } : {}),
    messages: session.messages,
  };
}

export async function writeChatThread(thread: ChatThread): Promise<void> {
  const sessions = await loadSessions(thread.subjectId);
  const existing = sortSessions(sessions)[0];
  const session: ChatSession = {
    id: existing?.id ?? `session:${thread.subjectId}:${Date.now()}`,
    subjectId: thread.subjectId,
    ...(thread.chatId ? { chatId: thread.chatId } : {}),
    title: existing?.title ?? sessionTitle(thread.messages),
    messages: thread.messages,
    pinned: existing?.pinned ?? false,
    updatedAt: Date.now(),
  };
  await saveSession(session);
}

export async function loadAllChatThreads(): Promise<ChatThread[]> {
  const sessions = await loadSessions();
  return sortSessions(sessions).map((session) => ({
    subjectId: session.subjectId,
    ...(session.chatId ? { chatId: session.chatId } : {}),
    messages: session.messages,
  }));
}

export async function clearAllChatSessions(): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([SESSION_STORE, LEGACY_STORE], "readwrite");
  tx.objectStore(SESSION_STORE).clear();
  tx.objectStore(LEGACY_STORE).clear();
  await transactionDone(tx, db, "Could not clear the saved chats.");

  try {
    const keys = Object.keys(window.localStorage);
    for (const key of keys) {
      if (CHAT_LOCAL_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // localStorage can be blocked; IndexedDB is the authoritative store.
  }

  window.dispatchEvent(new Event(CHAT_UPDATED_EVENT));
  window.dispatchEvent(new Event(CHAT_SESSIONS_UPDATED_EVENT));
}
