/** Change against the previous month for the dashboard cards (SPEC §9). Pure. */
export interface Trend {
  direction: "up" | "down" | "same";
  /** size of the change: a share (0.05 = 5%) or percentage points (5 = 5 points); never rounds a real change to 0 */
  size: number;
  unit: "percent" | "points";
}

/** `values`: oldest first, the last one is now. null = not known. Returns null when there is nothing to compare with. */
export function monthTrend(values: readonly (number | null)[], unit: Trend["unit"]): Trend | null {
  const now = values.at(-1) ?? null;
  const before = values.at(-2) ?? null;
  if (now === null || before === null || (unit === "percent" && before === 0)) return null;
  const change = unit === "percent" ? (now - before) / before : (now - before) * 100;
  if (change === 0) return { direction: "same", size: 0, unit };
  const step = unit === "percent" ? 1000 : 10;
  return { direction: change > 0 ? "up" : "down", size: Math.max(1, Math.round(Math.abs(change) * step)) / step, unit };
}
