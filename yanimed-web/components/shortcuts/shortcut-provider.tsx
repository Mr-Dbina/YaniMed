"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  eventToState,
  isMac,
  matches,
  type Scope,
} from "@/lib/shortcuts-utils";
import { SHORTCUTS } from "@/lib/shortcuts-registry";
import { ShortcutsHelpModal } from "@/components/shortcuts/shortcuts-help-modal";

type Handler = (event: KeyboardEvent) => void;
type Registry = Map<string, Handler>;

interface ShortcutContextValue {
  register: (id: string, handler: Handler) => () => void;
  setScope: (scope: Scope, active: boolean) => () => void;
  toggleHelp: () => void;
}

const ShortcutContext = createContext<ShortcutContextValue | null>(null);

const CHAT_ROUTE = /^\/subjects\/[^/]+$/;

function scopeForPath(pathname: string): Scope | null {
  if (CHAT_ROUTE.test(pathname)) return "chat";
  if (pathname === "/mock-test") return "exam";
  return null;
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function isDialogOpen(): boolean {
  return Boolean(
    document.querySelector('[role="dialog"], [aria-modal="true"][role="alertdialog"]'),
  );
}

function isFocusedButton(): boolean {
  const active = document.activeElement;
  return Boolean(active?.matches("button, a, [role=button]"));
}

export function ShortcutProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const registryRef = useRef<Registry>(new Map());
  const routeScopeRef = useRef<Scope | null>(scopeForPath(pathname));
  const viewScopesRef = useRef<Set<Scope>>(new Set());
  const helpRef = useRef(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    routeScopeRef.current = scopeForPath(pathname);
  }, [pathname]);

  const toggleHelp = useCallback(() => {
    helpRef.current = !helpRef.current;
    setHelpOpen(helpRef.current);
  }, []);

  const closeHelp = useCallback(() => {
    helpRef.current = false;
    setHelpOpen(false);
  }, []);

  const register = useCallback((id: string, handler: Handler) => {
    registryRef.current.set(id, handler);
    return () => {
      if (registryRef.current.get(id) === handler) {
        registryRef.current.delete(id);
      }
    };
  }, []);

  const setScope = useCallback((scope: Scope, active: boolean) => {
    if (active) viewScopesRef.current.add(scope);
    else viewScopesRef.current.delete(scope);
    return () => viewScopesRef.current.delete(scope);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = eventToState(event);
      const mac = isMac();
      const helpCombo = matches(state, "mod+/", mac);
      const escape = state.key.toLowerCase() === "escape";

      if (helpCombo) {
        event.preventDefault();
        toggleHelp();
        return;
      }
      if (isEditable(event.target) && !state.mod) return;
      if (isDialogOpen() && !escape) return;
      if (escape) {
        if (helpOpen) closeHelp();
        return;
      }

      const routeScope = routeScopeRef.current;
      const activeScopes = new Set<Scope>(routeScope ? ["general", routeScope] : ["general"]);
      viewScopesRef.current.forEach((scope) => activeScopes.add(scope));

      for (const shortcut of SHORTCUTS) {
        if (!activeScopes.has(shortcut.scope)) continue;
        if (shortcut.id === "showHelp" || shortcut.id === "closeOverlay") continue;
        if (isEditable(event.target) && !shortcut.allowInEditable) continue;
        if (shortcut.bareKey && isFocusedButton() && !shortcut.choiceControl) continue;
        const combo = shortcut.keys.some((key) => matches(state, key, mac));
        if (!combo) continue;
        const handler = registryRef.current.get(shortcut.id);
        if (!handler) continue;
        event.preventDefault();
        handler(event);
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleHelp, closeHelp, helpOpen]);

  const value = useMemo(
    () => ({ register, setScope, toggleHelp }),
    [register, setScope, toggleHelp],
  );

  return (
    <ShortcutContext.Provider value={value}>
      {children}
      <ShortcutsHelpModal open={helpOpen} onClose={closeHelp} />
    </ShortcutContext.Provider>
  );
}

export function useShortcut(id: string, handler: Handler): void {
  const context = useContext(ShortcutContext);
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  });
  const stable = useCallback((event: KeyboardEvent) => handlerRef.current(event), []);

  useEffect(() => {
    if (!context) return undefined;
    return context.register(id, stable);
  }, [context, id, stable]);
}

export function useShortcutScope(scope: Scope, active: boolean): void {
  const context = useContext(ShortcutContext);
  useEffect(() => {
    if (!context) return undefined;
    return context.setScope(scope, active);
  }, [context, scope, active]);
}
