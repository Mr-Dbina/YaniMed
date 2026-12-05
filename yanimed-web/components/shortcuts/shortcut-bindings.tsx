"use client";

import { useRouter } from "next/navigation";
import { useSidebarStore } from "@/lib/stores/sidebar-store";
import { useShortcut } from "@/components/shortcuts/shortcut-provider";

export function ShortcutBindings() {
  const router = useRouter();
  const toggleSidebar = useSidebarStore((state) => state.toggle);

  useShortcut("toggleSidebar", () => toggleSidebar());
  useShortcut("quickSearch", () => {
    window.dispatchEvent(new CustomEvent("yanimed:quick-search"));
  });
  useShortcut("goToSubjects", () => router.push("/subjects"));
  useShortcut("goToMockTest", () => router.push("/mock-test"));
  useShortcut("goToDashboard", () => router.push("/dashboard"));
  useShortcut("goToSettings", () => router.push("/settings/general"));

  return null;
}
