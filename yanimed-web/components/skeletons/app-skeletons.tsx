import type { ReactNode } from "react";

function Bar({ className }: { className?: string }) {
  return <span className={`skeleton__bar${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`skeleton__card${className ? ` ${className}` : ""}`}>{children}</div>;
}

function Header({
  actions,
  subtitleWidth,
}: {
  actions: ReactNode;
  subtitleWidth: string;
}) {
  return (
    <div className="skeleton__header">
      <div className="skeleton__intro">
        <span className="skeleton__icon skeleton__pulse" aria-hidden="true" />
        <div className="skeleton__intro-text">
          <Bar className="skeleton__title" />
          <Bar className={subtitleWidth} />
        </div>
      </div>
      <div className="skeleton__actions">{actions}</div>
    </div>
  );
}

export function DashboardSkeletonBody() {
  return (
    <div className="skeleton__body" aria-hidden="true">
      <section className="skeleton__kpis">
        {Array.from({ length: 4 }, (_, index) => (
          <Card key={index} className="skeleton__kpi">
            <Bar className="skeleton__label" />
            <Bar className="skeleton__metric" />
          </Card>
        ))}
      </section>
      <div className="skeleton__panels">
        <Card className="skeleton__panel">
          <Bar className="skeleton__panel-title" />
          <Bar className="skeleton__panel-subtitle" />
          <div className="skeleton__rows">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="skeleton__row">
                <Bar className="skeleton__row-name" />
                <Bar className="skeleton__row-bar skeleton__pulse" />
                <Bar className="skeleton__row-value" />
              </div>
            ))}
          </div>
        </Card>
        <Card className="skeleton__panel">
          <Bar className="skeleton__panel-title" />
          <Bar className="skeleton__panel-subtitle" />
          <div className="skeleton__rows">
            {Array.from({ length: 4 }, (_, index) => (
              <Bar key={index} className="skeleton__list-row" />
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="skeleton skeleton--dashboard" role="status" aria-label="Loading dashboard">
      <Header
        subtitleWidth="skeleton__subtitle--dashboard"
        actions={<span className="skeleton__pill skeleton__pill--range skeleton__pulse" aria-hidden="true" />}
      />
      <DashboardSkeletonBody />
    </div>
  );
}

export function SubjectsSkeleton() {
  return (
    <div className="skeleton skeleton--subjects" role="status" aria-label="Loading subjects">
      <Header
        subtitleWidth="skeleton__subtitle--subjects"
        actions={
          <>
            <span className="skeleton__pill skeleton__pill--search skeleton__pulse" aria-hidden="true" />
            <span className="skeleton__pill skeleton__pill--new skeleton__pulse" aria-hidden="true" />
            <span className="skeleton__pill skeleton__pill--icon skeleton__pulse" aria-hidden="true" />
          </>
        }
      />
      <div className="skeleton__subject-cards">
        {Array.from({ length: 6 }, (_, index) => (
          <Card key={index} className="skeleton__subject-card">
            <Bar className="skeleton__subject-title" />
            <Bar className="skeleton__subject-meta" />
            <Bar className="skeleton__subject-action skeleton__pulse" />
          </Card>
        ))}
      </div>
    </div>
  );
}

export function MockTestSkeleton() {
  return (
    <div className="skeleton skeleton--mock-test" role="status" aria-label="Loading mock tests">
      <Header
        subtitleWidth="skeleton__subtitle--mock"
        actions={<span className="skeleton__pill skeleton__pill--search skeleton__pulse" aria-hidden="true" />}
      />
      <div className="skeleton__test-cards">
        {Array.from({ length: 4 }, (_, index) => (
          <Card key={index} className="skeleton__test-card">
            <div className="skeleton__test-top">
              <Bar className="skeleton__test-title" />
              <span className="skeleton__badge skeleton__pulse" aria-hidden="true" />
            </div>
            <Bar className="skeleton__test-meta" />
            <Bar className="skeleton__test-meta skeleton__test-meta--short" />
          </Card>
        ))}
      </div>
    </div>
  );
}
