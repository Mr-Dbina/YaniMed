"use client";

import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useSidebarStore } from "@/lib/stores/sidebar-store";
import { SettingsMenu } from "@/components/settings/settings-menu";
import { loadChatThread, loadAllChatThreads } from "@/lib/chat-storage";
import { useAuth } from "@/lib/supabase/auth-provider";
import {
  ChevronDown,
  ChevronRight,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Sun,
  X,
} from "lucide-react";
import type { Subject } from "@/lib/types";
import { isMockTestEnabled } from "@/lib/mock-test-flag";
import { getNavItems } from "@/lib/navigation";
import { useI18n } from "@/lib/i18n";

const RECENTS_OPEN_KEY = "yanimed:recents-open";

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

interface SearchChatItem {
  subjectId: string;
  subjectName: string;
  lastMessage: string;
  lastMessageTime: number;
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

  const [prompts, setPrompts] = useState<{ id: string; content: string }[]>([]);
  const [isRecentsOpen, setIsRecentsOpen] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem(RECENTS_OPEN_KEY);
      if (stored !== null) return stored === "true";
    } catch {
      // localStorage unavailable
    }
    return true;
  });

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchChats, setSearchChats] = useState<SearchChatItem[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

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
      if (event.key === "Escape" && isSearchOpen) {
        setIsSearchOpen(false);
        setSearchQuery("");
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isSearchOpen]);

  useEffect(() => {
    if (isSearchOpen) {
      searchInputRef.current?.focus();
      void loadAllChatThreads().then((threads) => {
        const items: SearchChatItem[] = threads
          .filter((thread) => thread.messages.length > 0)
          .map((thread) => {
            const subject = subjects.find((s) => s.backendSubjectId === thread.subjectId || s.id === thread.subjectId);
            const userMessages = thread.messages.filter((m) => m.role === "user");
            const lastUserMessage = userMessages[userMessages.length - 1];
            const lastMessageIndex = thread.messages.findIndex((m) => m.id === lastUserMessage?.id);
            return {
              subjectId: thread.subjectId,
              subjectName: subject?.name ?? "Unknown Subject",
              lastMessage: lastUserMessage?.content ?? "",
              lastMessageTime: lastMessageIndex >= 0 ? lastMessageIndex : Date.now(),
            };
          })
          .sort((a, b) => b.lastMessageTime - a.lastMessageTime);
        setSearchChats(items);
      });
    }
  }, [isSearchOpen, subjects]);

  const toggleRecents = () => {
    setIsRecentsOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(RECENTS_OPEN_KEY, String(next));
      } catch {
        // localStorage unavailable
      }
      return next;
    });
  };

  useEffect(() => {
    if (!currentSubject) return undefined;
    const key = currentSubject.backendSubjectId ?? currentSubject.id;
    let cancelled = false;

    void loadChatThread(key)
      .then((thread) => {
        if (cancelled) return;
        if (!thread) {
          setPrompts([]);
          return;
        }
        const userPrompts = thread.messages
          .filter((message) => message.role === "user")
          .map((message) => ({ id: message.id, content: message.content }));
        userPrompts.reverse();
        setPrompts(userPrompts);
      })
      .catch(() => {
        if (!cancelled) setPrompts([]);
      });

    return () => {
      cancelled = true;
    };
  }, [currentSubject, currentSubject?.lastMessage]);

  const displayedPrompts = currentSubject ? prompts : [];

  const handlePromptClick = (messageId: string) => {
    const target = document.getElementById(`msg-${messageId}`);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (window.matchMedia("(max-width: 767px)").matches) {
      useSidebarStore.setState({ isCollapsed: true });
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

        {currentSubject && (
          <div className="sidebar__recents">
            <div className="sidebar__recents-header">
              <button
                type="button"
                className="sidebar__recents-toggle"
                aria-expanded={isRecentsOpen}
                onClick={toggleRecents}
              >
                <span className="sidebar__recents-label">{t("Recents")}</span>
                {isRecentsOpen ? (
                  <ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
                )}
              </button>
            </div>

            {isRecentsOpen && displayedPrompts.length > 0 && (
              <div className="sidebar__recents-list" role="list">
                {displayedPrompts.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    className="sidebar__recents-item"
                    title={prompt.content}
                    onClick={() => handlePromptClick(prompt.id)}
                  >
                    <span className="sidebar__recents-text">{prompt.content}</span>
                  </button>
                ))}
              </div>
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
                  chat.lastMessage.toLowerCase().includes(searchQuery.toLowerCase())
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
                        key={chat.subjectId}
                        type="button"
                        className="search-modal__item"
                        onClick={() => {
                          const subject = subjects.find((s) => s.backendSubjectId === chat.subjectId || s.id === chat.subjectId);
                          if (subject) {
                            onSelectSubject(subject.id);
                            setIsSearchOpen(false);
                            setSearchQuery("");
                          }
                        }}
                      >
                        <MessageSquare size={18} strokeWidth={1.75} className="search-modal__item-icon" aria-hidden="true" />
                        <div className="search-modal__item-content">
                          <span className="search-modal__item-title">{chat.subjectName}</span>
                          <span className="search-modal__item-preview">{chat.lastMessage}</span>
                        </div>
                        <span className="search-modal__item-time">
                          {formatRelativeTime(chat.lastMessageTime)}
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
