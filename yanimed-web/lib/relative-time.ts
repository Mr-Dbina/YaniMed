const DIVISIONS: Array<{ amount: number; unit: Intl.RelativeTimeFormatUnit }> = [
  { amount: 60, unit: "second" },
  { amount: 60, unit: "minute" },
  { amount: 24, unit: "hour" },
  { amount: 7, unit: "day" },
  { amount: 4.34524, unit: "week" },
  { amount: 12, unit: "month" },
  { amount: Number.POSITIVE_INFINITY, unit: "year" },
];

const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function formatRelativeTime(input: string | number | Date): string | null {
  if (input === null || input === undefined || input === "") return null;
  const time = new Date(input).getTime();
  if (!Number.isFinite(time)) return null;
  const deltaSeconds = (time - Date.now()) / 1000;
  if (Math.abs(deltaSeconds) < 60) return "just now";
  let value = deltaSeconds;
  for (const division of DIVISIONS) {
    if (Math.abs(value) < division.amount) {
      return formatter.format(Math.round(value), division.unit);
    }
    value /= division.amount;
  }
  return "just now";
}

export function formatExactTime(input: string | number | Date): string | null {
  const time = new Date(input).getTime();
  if (!Number.isFinite(time)) return null;
  return new Date(time).toLocaleString();
}
