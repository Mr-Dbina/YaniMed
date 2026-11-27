import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { MockTestScreen } from "@/components/mock-test/mock-test-screen";
import { isMockTestEnabled } from "@/lib/mock-test-flag";

export default function MockTestPage() {
  if (!isMockTestEnabled()) notFound();
  return (
    <AppShell>
      <Suspense fallback={<div className="mock-test" />}>
        <MockTestScreen />
      </Suspense>
    </AppShell>
  );
}
