import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { DashboardScreen } from "@/components/dashboard/dashboard-screen";
import { isMockTestEnabled } from "@/lib/mock-test-flag";

export default function DashboardPage() {
  if (!isMockTestEnabled()) notFound();
  return (
    <AppShell>
      <DashboardScreen />
    </AppShell>
  );
}
