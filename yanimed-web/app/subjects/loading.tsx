import { AppShell } from "@/components/app-shell";
import { SubjectsSkeleton } from "@/components/skeletons/app-skeletons";

export default function Loading() {
  return (
    <AppShell>
      <SubjectsSkeleton />
    </AppShell>
  );
}
