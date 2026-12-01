import { AppShell } from "@/components/app-shell";
import { MockTestSkeleton } from "@/components/skeletons/app-skeletons";

export default function Loading() {
  return (
    <AppShell>
      <MockTestSkeleton />
    </AppShell>
  );
}
