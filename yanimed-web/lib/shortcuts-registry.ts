import type { ShortcutSpec } from "@/lib/shortcuts-utils";

export const SHORTCUTS: ShortcutSpec[] = [
  { id: "toggleSidebar", label: "Toggle sidebar", scope: "general", keys: ["mod+B"] },
  { id: "quickSearch", label: "Quick search", scope: "general", keys: ["mod+K"] },
  { id: "goToSubjects", label: "Go to Subjects", scope: "general", keys: ["mod+Shift+S"] },
  { id: "goToMockTest", label: "Go to Mock Test", scope: "general", keys: ["mod+Shift+M"] },
  { id: "goToDashboard", label: "Go to Dashboard", scope: "general", keys: ["mod+Shift+D"] },
  { id: "goToSettings", label: "Go to Settings", scope: "general", keys: ["mod+,"] },
  { id: "showHelp", label: "Show keyboard shortcuts", scope: "general", keys: ["mod+/"], allowInEditable: true },
  { id: "closeOverlay", label: "Close dialog", scope: "general", keys: ["Escape"], allowInEditable: true },
  { id: "newChat", label: "New chat", scope: "chat", keys: ["mod+Shift+O"] },
  { id: "pickA", label: "Select option A", scope: "exam", keys: ["A"], bareKey: true, choiceControl: true },
  { id: "pickB", label: "Select option B", scope: "exam", keys: ["B"], bareKey: true, choiceControl: true },
  { id: "pickC", label: "Select option C", scope: "exam", keys: ["C"], bareKey: true, choiceControl: true },
  { id: "pickD", label: "Select option D", scope: "exam", keys: ["D"], bareKey: true, choiceControl: true },
  { id: "answerContinue", label: "Answer & Continue", scope: "exam", keys: ["Enter"], bareKey: true },
  { id: "skip", label: "Skip question", scope: "exam", keys: ["Shift+S"] },
  { id: "previous", label: "Previous question", scope: "exam", keys: ["ArrowLeft"] },
  { id: "next", label: "Next question", scope: "exam", keys: ["ArrowRight"] },
];

export const SHORTCUTS_BY_SCOPE: Record<string, ShortcutSpec[]> = {
  general: SHORTCUTS.filter((shortcut) => shortcut.scope === "general"),
  chat: SHORTCUTS.filter((shortcut) => shortcut.scope === "chat"),
  exam: SHORTCUTS.filter((shortcut) => shortcut.scope === "exam"),
};
