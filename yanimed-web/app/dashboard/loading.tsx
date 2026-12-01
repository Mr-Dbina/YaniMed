import { AppShell } from "@/components/app-shell";
import { DashboardSkeleton } from "@/components/skeletons/app-skeletons";

export default function Loading() {
  return (
    <AppShell>
      <DashboardSkeleton />
    </AppShell>
  );
}
