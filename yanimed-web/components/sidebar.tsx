"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useSidebarStore } from "@/lib/stores/sidebar-store";
import { SettingsMenu } from "@/components/settings/settings-menu";
import { CHAT_SESSIONS_UPDATED_EVENT, CHAT_UPDATED_EVENT, loadSessions, patchSession, deleteSessionById, recentsForSubject, searchMessages, sessionTitle, type ChatSearchHit, type ChatSession } from "@/lib/chat-storage";
import { useAuth } from "@/lib/supabase/auth-provider";
import {
  Book,
  Check,
  ChevronDown,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { Subject } from "@/lib/types";
import { isMockTestEnabled } from "@/lib/mock-test-flag";
import { getNavItems } from "@/lib/navigation";
import { useI18n } from "@/lib/i18n";
import { useShortcut } from "@/components/shortcuts/shortcut-provider";

const subscribeMounted = () => () => {};

function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diffMs = now - timestamp;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w`;
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

interface SidebarProps {
  subjects: Subject[];
  activeSubjectId: string | null;
  currentSubject?: Subject | null;
  onSelectSubject: (id: string) => void;
  onAddSubject: () => void;
  onUpdateSubject?: (id: string, patch: Partial<Omit<Subject, "id">>) => void;
  onDeleteSubject?: (id: string) => void;
}

interface SearchChatItem extends ChatSearchHit {
  subjectName: string;
}

function subjectKeyFor(subjects: Subject[], session: ChatSession): string {
  const subject = subjects.find((item) =>
    item.backendSubjectId === session.subjectId || item.id === session.subjectId,
  );
  return subject?.backendSubjectId ?? subject?.id ?? session.subjectId;
}

export function Sidebar({
  currentSubject,
  onAddSubject,
  subjects,
  onSelectSubject,
}: SidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const navItems = getNavItems(isMockTestEnabled());
  const { t } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const { signOut } = useAuth();
  const isCollapsed = useSidebarStore((state) => state.isCollapsed);
  const toggle = useSidebarStore((state) => state.toggle);
  const mounted = useSyncExternalStore(subscribeMounted, () => true, () => false);

  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; top: number; right: number } | null>(null);
  const [recentsFilter, setRecentsFilter] = useState<"all" | "pinned">("all");
  const [isRecentsFilterOpen, setIsRecentsFilterOpen] = useState(false);
  const [recentsFilterAnchor, setRecentsFilterAnchor] = useState<{ top: number; left: number } | null>(null);
  const [renamingSession, setRenamingSession] = useState<ChatSession | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const [isNewSessionOpen, setIsNewSessionOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const currentKey = currentSubject?.backendSubjectId ?? currentSubject?.id ?? null;
  const previousSubjectKey = useRef(currentKey);
  if (previousSubjectKey.current !== currentKey) {
    previousSubjectKey.current = currentKey;
    setRecentsFilter("all");
    setIsRecentsFilterOpen(false);
  }
  const [searchQuery, setSearchQuery] = useState("");
  const [searchChats, setSearchChats] = useState<SearchChatItem[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useShortcut("newChat", () => setIsNewSessionOpen(true));
  useEffect(() => {
    const openSearch = () => setIsSearchOpen(true);
    window.addEventListener("yanimed:quick-search", openSearch);
    return () => window.removeEventListener("yanimed:quick-search", openSearch);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const route of ["/dashboard", "/subjects", "/mock-test", "/analytics", "/settings/general"]) {
        router.prefetch(route);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [router]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (isRecentsFilterOpen) setIsRecentsFilterOpen(false);
      else if (menu) setMenu(null);
      else if (renamingSession) setRenamingSession(null);
      else if (isNewSessionOpen) setIsNewSessionOpen(false);
      else if (isSearchOpen) {
        setIsSearchOpen(false);
        setSearchQuery("");
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isRecentsFilterOpen, menu, renamingSession, isNewSessionOpen, isSearchOpen]);

  useEffect(() => {
    if (!menu) return undefined;
    const close = (event: MouseEvent) => {
      if (!(event.target as Element).closest?.("[data-session-menu], [data-session-more]")) {
        setMenu(null);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  useEffect(() => {
    if (!isRecentsFilterOpen) return undefined;
    const close = (event: MouseEvent) => {
      if (!(event.target as Element).closest?.("[data-recents-filter]")) {
        setIsRecentsFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [isRecentsFilterOpen]);

  useEffect(() => {
    const sync = () => {
      const id = new URLSearchParams(window.location.search).get("session");
      queueMicrotask(() => setActiveSessionId(id));
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener(CHAT_UPDATED_EVENT, sync);
    window.addEventListener(CHAT_SESSIONS_UPDATED_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(CHAT_UPDATED_EVENT, sync);
      window.removeEventListener(CHAT_SESSIONS_UPDATED_EVENT, sync);
    };
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void loadSessions()
        .then((items) => {
          if (!cancelled) setSessions(items);
        })
        .catch(() => undefined);
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(CHAT_UPDATED_EVENT, refresh);
    window.addEventListener(CHAT_SESSIONS_UPDATED_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
      window.removeEventListener(CHAT_UPDATED_EVENT, refresh);
      window.removeEventListener(CHAT_SESSIONS_UPDATED_EVENT, refresh);
    };
  }, []);

  useEffect(() => {
    if (!isSearchOpen) return undefined;
    searchInputRef.current?.focus();
    void loadSessions().then((items) => {
      const subjectNameFor = (subjectId: string) => {
        const subject = subjects.find((s) => s.backendSubjectId === subjectId || s.id === subjectId);
        return subject?.name ?? "Unknown Subject";
      };
      const hits = searchQuery.trim()
        ? searchMessages(items, searchQuery)
        : items.flatMap((session) => session.messages.slice(-1).map((message) => ({
            subjectId: session.subjectId,
            sessionId: session.id,
            messageId: message.id,
            role: message.role,
            content: message.content,
            updatedAt: session.updatedAt,
          })));
      const itemsForSearch: SearchChatItem[] = hits
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((hit) => ({ ...hit, subjectName: subjectNameFor(hit.subjectId) }));
      setSearchChats(itemsForSearch);
    }).catch(() => setSearchChats([]));
    return undefined;
  }, [isSearchOpen, searchQuery, subjects]);

  const confirmNewSession = () => {
    setIsNewSessionOpen(false);
    if (/^\/subjects\/[^/]+$/.test(pathname)) {
      router.replace(pathname, { scroll: false });
      window.dispatchEvent(new Event("yanimed:chat-changed"));
      if (window.matchMedia("(max-width: 1023px)").matches) {
        useSidebarStore.setState({ isCollapsed: true });
      }
    } else {
      router.push("/subjects");
    }
  };

  const isSubjectPage = /^\/subjects\/[^/]+$/.test(pathname);
  const sortedSessions = isSubjectPage
    ? recentsForSubject(
        sessions,
        [currentKey, currentSubject?.id].filter((key): key is string => Boolean(key)),
        recentsFilter === "pinned",
      )
    : [];

  const refreshSessions = () => {
    void loadSessions().then(setSessions).catch(() => undefined);
  };

  const handleSessionClick = (session: ChatSession) => {
    const key = subjectKeyFor(subjects, session);
    const subject = subjects.find((item) => item.id === key || item.backendSubjectId === key);
    if (subject) onSelectSubject(subject.id);
    router.push(`/subjects/${key}?session=${session.id}`);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      useSidebarStore.setState({ isCollapsed: true });
    }
  };

  const commitRename = async (session: ChatSession) => {
    const title = renameValue.trim() || sessionTitle(session.messages);
    setRenamingSession(null);
    await patchSession(session.id, { title }).catch(() => undefined);
    refreshSessions();
  };

  const handleDelete = async (session: ChatSession) => {
    setMenu(null);
    await deleteSessionById(session.id).catch(() => undefined);
    refreshSessions();
    if (activeSessionId === session.id || (currentKey === session.subjectId && !activeSessionId)) {
      router.replace(`/subjects/${subjectKeyFor(subjects, session)}`);
    }
  };

  const activeTheme = mounted ? resolvedTheme : "light";

  return (
    <>
      <aside className={`sidebar${isCollapsed ? " sidebar--collapsed" : ""}`}>
        <div className="sidebar__inner">
          <div className="sidebar__header">
            <span className="sidebar__brand">YaniMed</span>
            <div className="sidebar__header-actions">
              <button
                type="button"
                aria-label="Collapse sidebar"
                onClick={toggle}
                className="icon-button"
              >
                <PanelLeft size={18} strokeWidth={1.75} className="sidebar__icon" aria-hidden="true" />
              </button>
            </div>
          </div>

          <button type="button" className="sidebar__new nav-item" onClick={onAddSubject}>
            <span className="nav-icon">
              <Plus size={18} strokeWidth={1.75} className="sidebar__icon" aria-hidden="true" />
            </span>
              {t("New")}
            </button>

          <nav className="sidebar__nav">
            <button
              type="button"
              className="sidebar__link sidebar__link--button nav-item"
              onClick={() => setIsSearchOpen(true)}
            >
              <span className="nav-icon">
                <Search size={18} strokeWidth={1.75} className="sidebar__icon" aria-hidden="true" />
              </span>
              {t("Search")}
            </button>
          {navItems.map((item) => {
            const active = pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                className={`sidebar__link nav-item${active ? " sidebar__link--active" : ""}`}
                data-active={active}
              >
                <span className="nav-icon">
                  <Icon size={18} strokeWidth={1.75} className="sidebar__icon" aria-hidden="true" />
                </span>
                  {t(item.label)}
                </Link>
            );
          })}
        </nav>

        {isSubjectPage && (
        <div className="sidebar__recents">
          <div className="sidebar__recents-header">
            <button
              type="button"
              data-recents-filter
              className="sidebar__recents-filter-trigger"
              aria-haspopup="menu"
              aria-expanded={isRecentsFilterOpen}
              onClick={(event) => {
                if (isRecentsFilterOpen) {
                  setIsRecentsFilterOpen(false);
                  return;
                }
                const rect = event.currentTarget.getBoundingClientRect();
                setRecentsFilterAnchor({ top: rect.bottom + 4, left: rect.left });
                setIsRecentsFilterOpen(true);
              }}
            >
              <span className="sidebar__recents-label">
                {recentsFilter === "pinned" ? t("Pinned") : t("Recents")}
              </span>
              <ChevronDown
                size={14}
                strokeWidth={1.8}
                className={`sidebar__recents-chevron${isRecentsFilterOpen ? " sidebar__recents-chevron--open" : ""}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="sidebar__recents-add"
              aria-label="New session"
              title="New session"
              onClick={(event) => {
                event.stopPropagation();
                setIsNewSessionOpen(true);
              }}
            >
              <Plus size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          {sortedSessions.length > 0 && (
              <div className="sidebar__recents-list" role="list">
                {sortedSessions.map((session) => {
                  const isActive = activeSessionId === session.id ||
                    (!activeSessionId && currentKey === session.subjectId);
                  return (
                    <div
                      key={session.id}
                      className={`sidebar__session${isActive ? " sidebar__session--active" : ""}`}
                      role="listitem"
                    >
                      <div className="sidebar__session-row">
                        <button
                          type="button"
                          className="sidebar__session-open"
                          title={session.title}
                          onClick={() => handleSessionClick(session)}
                        >
                          <Book size={16} strokeWidth={1.7} className="sidebar__session-icon" aria-hidden="true" />
                          {session.pinned && <Pin size={12} strokeWidth={2} className="sidebar__session-pin" aria-label="Pinned" />}
                          <span className="sidebar__recents-text">{session.title}</span>
                        </button>
                        <button
                          type="button"
                          data-session-more
                          className="sidebar__session-action sidebar__session-more"
                          aria-label="Chat options"
                          aria-haspopup="menu"
                          aria-expanded={menu?.id === session.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            event.preventDefault();
                            if (menu?.id === session.id) {
                              setMenu(null);
                              return;
                            }
                            const rect = event.currentTarget.getBoundingClientRect();
                            setMenu({ id: session.id, top: rect.bottom + 4, right: window.innerWidth - rect.right });
                          }}
                        >
                          <svg viewBox="0 0 24 24" width="16" height={16} fill="currentColor" aria-hidden="true">
                            <circle cx="12" cy="5" r="1.8" />
                            <circle cx="12" cy="12" r="1.8" />
                            <circle cx="12" cy="19" r="1.8" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {recentsFilter === "pinned" && sortedSessions.length === 0 && (
              <div className="sidebar__recents-empty">{t("No pinned sessions")}</div>
            )}
        </div>
        )}
      </div>

      <div className="sidebar__bottom">
        <div className="sidebar__settings">
          <SettingsMenu />
        </div>

        <button
          type="button"
          className="sidebar__row sidebar__signout nav-item"
          onClick={async () => {
            await signOut();
            router.push("/login");
          }}
        >
          <span className="nav-icon">
            <LogOut size={18} strokeWidth={1.75} className="sidebar__icon" aria-hidden="true" />
          </span>
          <span>{t("Sign out")}</span>
        </button>

        <div className="sidebar__row sidebar__footer">
          <span className="sidebar__footer-label">
            {activeTheme === "dark" ? (
              <Moon size={20} strokeWidth={1.7} className="sidebar__icon" aria-hidden="true" />
            ) : (
              <Sun size={20} strokeWidth={1.7} className="sidebar__icon" aria-hidden="true" />
            )}
            {t("Appearance")}
          </span>
          <button type="button" className="theme-toggle" role="switch"
            aria-label="Appearance" aria-checked={activeTheme === "dark"}
            onClick={() => setTheme(activeTheme === "dark" ? "light" : "dark")}>
            <span
              className={`theme-toggle__option${activeTheme === "light" ? " theme-toggle__option--active" : ""}`}
            >
              <Sun size={14} strokeWidth={1.75} className="sidebar__icon" aria-hidden="true" />
            </span>
            <span
              className={`theme-toggle__option${activeTheme === "dark" ? " theme-toggle__option--active" : ""}`}
            >
              <Moon size={14} strokeWidth={1.75} className="sidebar__icon" aria-hidden="true" />
            </span>
          </button>
        </div>
      </div>
    </aside>

      {mounted && isRecentsFilterOpen && recentsFilterAnchor && createPortal(
        <div
          data-recents-filter
          role="menu"
          aria-label="Filter sessions"
          className="sidebar__filter-menu sidebar__filter-menu--portal"
          style={{ top: recentsFilterAnchor.top, left: recentsFilterAnchor.left }}
        >
          {(["all", "pinned"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={recentsFilter === value}
              className="sidebar__filter-menu-item"
              onClick={() => {
                setRecentsFilter(value);
                setIsRecentsFilterOpen(false);
              }}
            >
              {value === "all" ? t("All") : t("Pinned")}
              {recentsFilter === value && <Check size={14} strokeWidth={2} aria-hidden="true" />}
            </button>
          ))}
        </div>,
        document.body,
      )}

      {mounted && menu && (() => {
        const session = sessions.find((item) => item.id === menu.id);
        if (!session) return null;
        return createPortal(
          <div
            data-session-menu
            role="menu"
            aria-label="Chat options"
            className="sidebar__session-menu sidebar__session-menu--portal"
            style={{ top: menu.top, right: menu.right }}
          >
            <button
              type="button"
              role="menuitem"
              className="sidebar__session-menu-item"
              onClick={() => {
                setMenu(null);
                void patchSession(session.id, { pinned: !session.pinned }).then(refreshSessions);
              }}
            >
              {session.pinned ? <PinOff size={15} strokeWidth={1.8} aria-hidden="true" /> : <Pin size={15} strokeWidth={1.8} aria-hidden="true" />}
              {session.pinned ? "Unpin" : "Pin"}
            </button>
            <button
              type="button"
              role="menuitem"
              className="sidebar__session-menu-item"
              onClick={() => {
                setMenu(null);
                setRenameValue(session.title);
                setRenamingSession(session);
              }}
            >
              <Pencil size={15} strokeWidth={1.8} aria-hidden="true" />
              Rename
            </button>
            <button
              type="button"
              role="menuitem"
              className="sidebar__session-menu-item sidebar__session-menu-item--danger"
              onClick={() => void handleDelete(session)}
            >
              <Trash2 size={15} strokeWidth={1.8} aria-hidden="true" />
              Delete
            </button>
          </div>,
          document.body,
        );
      })()}

      {mounted && renamingSession && (
        <div
          className="new-session-modal__overlay"
          onClick={() => setRenamingSession(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Rename chat"
        >
          <div className="new-session-modal" onClick={(event) => event.stopPropagation()}>
            <h2 className="new-session-modal__title">Rename chat</h2>
            <input
              className="sidebar__session-rename-input sidebar__session-rename-input--modal"
              value={renameValue}
              autoFocus
              aria-label="Session title"
              onChange={(event) => setRenameValue(event.target.value)}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Enter") void commitRename(renamingSession);
                if (event.key === "Escape") setRenamingSession(null);
              }}
            />
            <div className="new-session-modal__actions">
              <button
                type="button"
                className="new-session-modal__cancel"
                onClick={() => setRenamingSession(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="new-session-modal__confirm"
                onClick={() => void commitRename(renamingSession)}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {isNewSessionOpen && (
        <div
          className="new-session-modal__overlay"
          onClick={() => setIsNewSessionOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Start a new session"
        >
          <div className="new-session-modal" onClick={(event) => event.stopPropagation()}>
            <h2 className="new-session-modal__title">New session?</h2>
            <p className="new-session-modal__text">
              This clears the current chat and starts a fresh Ask YaniMed session.
            </p>
            <div className="new-session-modal__actions">
              <button
                type="button"
                className="new-session-modal__cancel"
                onClick={() => setIsNewSessionOpen(false)}
                autoFocus
              >
                Cancel
              </button>
              <button type="button" className="new-session-modal__confirm" onClick={confirmNewSession}>
                New session
              </button>
            </div>
          </div>
        </div>
      )}

      {isSearchOpen && (
        <div
          className="search-modal__overlay"
          onClick={() => {
            setIsSearchOpen(false);
            setSearchQuery("");
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Search chats"
        >
          <div
            className="search-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="search-modal__header">
              <Search size={20} strokeWidth={1.75} className="search-modal__search-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                className="search-modal__input"
                placeholder="Search chats"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onClick={(event) => event.stopPropagation()}
                autoFocus
              />
              <button
                type="button"
                className="search-modal__close"
                onClick={() => {
                  setIsSearchOpen(false);
                  setSearchQuery("");
                }}
                aria-label="Close search"
              >
                <X size={20} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            <div className="search-modal__body">
              <div className="search-modal__section">
                {searchQuery ? "Results" : "Recent"}
              </div>
              {(() => {
                 const filtered = searchChats.filter((chat) =>
                   chat.subjectName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                   chat.content.toLowerCase().includes(searchQuery.toLowerCase())
                 );
                if (filtered.length === 0) {
                  return (
                    <div className="search-modal__empty" key="empty">
                      {searchQuery ? "No matching chats" : "No recent chats"}
                    </div>
                  );
                }
                return (
                  <div className="search-modal__list" role="list" key="list">
                    {filtered.map((chat) => (
                      <button
                        key={`${chat.sessionId}:${chat.messageId}`}
                        type="button"
                        className="search-modal__item"
                        onClick={() => {
                          const session = sessions.find((item) => item.id === chat.sessionId);
                          const key = session ? subjectKeyFor(subjects, session) : chat.subjectId;
                          const subject = subjects.find((s) => s.backendSubjectId === key || s.id === key);
                          const href = `/subjects/${key}?session=${chat.sessionId}&message=${chat.messageId}`;
                          setIsSearchOpen(false);
                          setSearchQuery("");
                          if (subject) onSelectSubject(subject.id);
                          if (pathname === `/subjects/${key}`) {
                            router.replace(href, { scroll: false });
                            window.dispatchEvent(new Event("yanimed:chat-changed"));
                          } else {
                            router.push(href);
                          }
                          if (window.matchMedia("(max-width: 1023px)").matches) {
                            useSidebarStore.setState({ isCollapsed: true });
                          }
                        }}
                      >
                        <MessageSquare size={18} strokeWidth={1.75} className="search-modal__item-icon" aria-hidden="true" />
                        <div className="search-modal__item-content">
                          <span className="search-modal__item-title">{chat.subjectName}</span>
                          <span className="search-modal__item-preview">{chat.content}</span>
                        </div>
                        <span className="search-modal__item-time">
                          {formatRelativeTime(chat.updatedAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
