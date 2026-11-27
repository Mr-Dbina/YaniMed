import {
  ClipboardList,
  GraduationCap,
  LayoutDashboard,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  feature?: "mock-test";
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, feature: "mock-test" },
  { label: "Subjects", href: "/subjects", icon: GraduationCap },
  { label: "Mock Test", href: "/mock-test", icon: ClipboardList, feature: "mock-test" },
];

export function getNavItems(mockTestEnabled: boolean): NavItem[] {
  return mockTestEnabled
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => item.feature !== "mock-test");
}
