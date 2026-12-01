import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { SubjectsSkeleton } from "@/components/skeletons/app-skeletons";

export default function Loading() {
  return (
    <Suspense
      fallback={
        <div className="app">
          <main className="app__main">
            <SubjectsSkeleton />
          </main>
        </div>
      }
    >
      <AppShell>
        <SubjectsSkeleton />
      </AppShell>
    </Suspense>
  );
}
