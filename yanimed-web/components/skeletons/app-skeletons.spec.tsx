import { describe, expect, it } from "vitest";
import {
  DashboardSkeletonBody,
  MockTestSkeleton,
  SubjectsSkeleton,
} from "./app-skeletons";

function count(node: unknown, className: string): number {
  if (!node || typeof node !== "object") return 0;
  const value = node as {
    type?: unknown;
    props?: { className?: string; children?: unknown };
  };
  let total = String(value.props?.className ?? "")
    .split(/\s+/)
    .filter((part) => part === className).length;
  const children = value.props?.children;
  if (Array.isArray(children)) {
    total += children.reduce<number>((sum, child) => sum + count(child, className), 0);
  } else if (children) {
    total += count(children, className);
  }
  return total;
}

describe("app skeletons", () => {
  it.each([
    [DashboardSkeletonBody(), "skeleton__kpi", 4],
    [SubjectsSkeleton(), "skeleton__subject-card", 6],
    [MockTestSkeleton(), "skeleton__test-card", 4],
  ])("renders the expected card count", (element, className, expected) => {
    expect(count(element, className)).toBe(expected);
  });
});
