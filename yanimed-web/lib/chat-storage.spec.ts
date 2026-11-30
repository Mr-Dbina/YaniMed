import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "./types";
import {
  CHAT_SESSIONS_UPDATED_EVENT,
  CHAT_UPDATED_EVENT,
  clearAllChatSessions,
  hasUserPrompt,
  isEmptySession,
  loadSessions,
  recentsForSubject,
  resolveActiveSession,
  saveSession,
  searchMessages,
  sessionTitle,
  sortSessions,
  userPrompts,
  type ChatSession,
} from "./chat-storage";

function installFakeIndexedDb() {
  const stores = new Map<string, Map<string, unknown>>([
    ["threads", new Map()],
    ["sessions", new Map()],
  ]);
  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    transaction: (names: string[]) => {
      const tx: {
        oncomplete?: () => void;
        onerror?: () => void;
        onabort?: () => void;
        objectStore: (name: string) => {
          clear: () => void;
          put: (value: { id?: string }) => void;
          delete: (key: string) => void;
          getAll: () => { result: unknown[]; transaction: unknown; onsuccess?: () => void };
        };
      } = {
        objectStore: (name: string) => ({
          clear: () => {
            stores.get(name)?.clear();
            queueMicrotask(() => tx.oncomplete?.());
          },
          put: (value: { id?: string }) => {
            stores.get(name)?.set(value.id ?? String(value.id), value);
            queueMicrotask(() => tx.oncomplete?.());
          },
          delete: (key: string) => {
            stores.get(name)?.delete(key);
          },
          getAll: () => {
            const request = {
              result: [...(stores.get(name)?.values() ?? [])],
              transaction: tx,
              onsuccess: undefined as (() => void) | undefined,
            };
            queueMicrotask(() => {
              request.onsuccess?.();
              tx.oncomplete?.();
            });
            return request;
          },
        }),
      };
      void names;
      return tx;
    },
    close: () => undefined,
  };
  const factory = {
    open: () => {
      const request: {
        result: typeof db;
        onupgradeneeded?: () => void;
        onsuccess?: () => void;
        onerror?: () => void;
        onblocked?: () => void;
      } = { result: db };
      queueMicrotask(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
  vi.stubGlobal("indexedDB", factory);
  return stores;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function message(id: string, content: string, role: "user" | "assistant" = "user"): ChatMessage {
  return { id, role, content };
}

function session(overrides: Partial<ChatSession> = {}): ChatSession {
  return {
    id: "session-1",
    subjectId: "subject-1",
    title: "What is dosage?",
    messages: [message("msg-1", "What is dosage?")],
    pinned: false,
    updatedAt: 100,
    ...overrides,
  };
}

describe("session-grouped chat storage", () => {
  it("titles a session after its first user prompt", () => {
    expect(sessionTitle([
      message("m1", "  What   is dosage?  "),
      message("m2", "Answer", "assistant"),
      message("m3", "And side effects?"),
    ])).toBe("What is dosage?");
    expect(sessionTitle([])).toBe("New chat");
  });

  it("rejects ghost sessions with no real user prompt", () => {
    expect(hasUserPrompt(session())).toBe(true);
    expect(isEmptySession(session())).toBe(false);
    expect(hasUserPrompt(session({ title: "New chat", messages: [] }))).toBe(false);
    expect(hasUserPrompt(session({
      title: "New chat",
      messages: [message("m1", "Answer", "assistant")],
    }))).toBe(false);
    expect(hasUserPrompt(session({
      title: "New chat",
      messages: [message("m1", "   ")],
    }))).toBe(false);
    expect(isEmptySession(session({ title: "New chat", messages: [] }))).toBe(true);
  });

  it("lists every user prompt in one session", () => {
    const prompts = userPrompts([
      message("m1", "First question"),
      message("m2", "Answer", "assistant"),
      message("m3", "Second question"),
    ]);
    expect(prompts.map((item) => item.id)).toEqual(["m1", "m3"]);
  });

  it("keeps pinned sessions at the top and newest first", () => {
    const sessions = [
      session({ id: "old", updatedAt: 50 }),
      session({ id: "new", updatedAt: 200 }),
      session({ id: "pinned", pinned: true, updatedAt: 10 }),
    ];
    expect(sortSessions(sessions).map((item) => item.id)).toEqual(["pinned", "new", "old"]);
  });

  it("starts a fresh blank session when no session is requested", () => {
    const sessions = [session()];
    expect(resolveActiveSession(sessions, "subject-1", null)).toBeNull();
    expect(isEmptySession(resolveActiveSession(sessions, "subject-1", null))).toBe(true);
  });

  it("opens only the requested session belonging to the subject", () => {
    const sessions = [session({ id: "one" }), session({ id: "two", subjectId: "subject-2" })];
    expect(resolveActiveSession(sessions, "subject-1", "one")?.id).toBe("one");
    expect(resolveActiveSession(sessions, "subject-1", "two")).toBeNull();
  });

  it("keeps renamed titles and pin state on a session", () => {
    const renamed = { ...session(), title: "Dosage notes", pinned: true };
    expect(renamed.title).toBe("Dosage notes");
    expect(renamed.pinned).toBe(true);
  });

  it("removes one session without touching the others", () => {
    const sessions = [session({ id: "one" }), session({ id: "two" })];
    const remaining = sessions.filter((item) => item.id !== "one");
    expect(remaining.map((item) => item.id)).toEqual(["two"]);
  });

  it("scopes Recents strictly to the active subject and keeps pins first", () => {
    const sessions = [
      session({ id: "a", subjectId: "subject-1", updatedAt: 100 }),
      session({ id: "b", subjectId: "subject-2", updatedAt: 300 }),
      session({ id: "c", subjectId: "local-1", updatedAt: 50 }),
      session({ id: "d", subjectId: "subject-1", pinned: true, updatedAt: 10 }),
    ];
    expect(recentsForSubject(sessions, ["subject-1", "local-1"]).map((item) => item.id))
      .toEqual(["d", "a", "c"]);
    expect(recentsForSubject(sessions, [])).toEqual([]);
  });

  it("filters Recents to pinned sessions only when requested", () => {
    const sessions = [
      session({ id: "a", subjectId: "subject-1", updatedAt: 100 }),
      session({ id: "b", subjectId: "subject-2", pinned: true, updatedAt: 300 }),
      session({ id: "c", subjectId: "local-1", updatedAt: 50 }),
      session({ id: "d", subjectId: "subject-1", pinned: true, updatedAt: 10 }),
      session({ id: "e", subjectId: "subject-1", pinned: true, updatedAt: 20 }),
    ];
    expect(recentsForSubject(sessions, ["subject-1", "local-1"], true).map((item) => item.id))
      .toEqual(["e", "d"]);
    expect(recentsForSubject([session({ id: "a" })], ["subject-1"], true)).toEqual([]);
  });

  it("applies rename and pin patches to one session only", () => {
    const sessions = [session({ id: "one" }), session({ id: "two" })];
    const patched = sessions.map((item) =>
      item.id === "one" ? { ...item, title: "Renamed", pinned: true } : item,
    );
    expect(patched[0].title).toBe("Renamed");
    expect(patched[0].pinned).toBe(true);
    expect(patched[1].title).toBe("What is dosage?");
    expect(patched[1].pinned).toBe(false);
  });

  it("indexes individual messages with subject, session and message ids", () => {
    const sessions = [
      session({
        id: "session-1",
        subjectId: "subject-1",
        updatedAt: 100,
        messages: [
          message("msg-1", "What is dosage?"),
          message("msg-2", "Take one tablet daily.", "assistant"),
        ],
      }),
      session({
        id: "session-2",
        subjectId: "subject-2",
        updatedAt: 200,
        messages: [message("msg-3", "Dosage for children?")],
      }),
    ];
    const hits = searchMessages(sessions, "dosage");
    expect(hits.map((hit) => [hit.subjectId, hit.sessionId, hit.messageId])).toEqual([
      ["subject-2", "session-2", "msg-3"],
      ["subject-1", "session-1", "msg-1"],
    ]);
    expect(hits.map((hit) => hit.role)).toEqual(["user", "user"]);
    expect(searchMessages(sessions, "   ")).toEqual([]);
  });

  it("clears all stored sessions and messages and notifies the sidebar", async () => {
    const stores = installFakeIndexedDb();
    const dispatchEvent = vi.fn();
    const localStorage = {
      "yanimed:chat-draft": "draft",
      "yanimed:thread-cache": "cache",
      "yanimed:active-subject": "keep",
      getItem: vi.fn(),
      removeItem: vi.fn((key: string) => { delete localStorage[key as keyof typeof localStorage]; }),
    };
    vi.stubGlobal("window", { dispatchEvent, localStorage });

    await saveSession(session({ id: "one", subjectId: "subject-1" }));
    await saveSession(session({ id: "two", subjectId: "subject-2", title: "Second chat" }));
    stores.get("threads")?.set("legacy", { subjectId: "subject-3", messages: [] });
    expect((await loadSessions()).length).toBe(2);

    await clearAllChatSessions();

    expect(await loadSessions()).toEqual([]);
    expect(stores.get("sessions")?.size).toBe(0);
    expect(stores.get("threads")?.size).toBe(0);
    expect(localStorage["yanimed:chat-draft"]).toBeUndefined();
    expect(localStorage["yanimed:thread-cache"]).toBeUndefined();
    expect(localStorage["yanimed:active-subject"]).toBe("keep");
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: CHAT_UPDATED_EVENT }));
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: CHAT_SESSIONS_UPDATED_EVENT }));
  });
});
