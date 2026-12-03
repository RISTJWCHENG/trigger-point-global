/** Bucket labels, streaks, Brier scores, and saver alerts. Pure functions. */

export function valueBuckets(edges: number[]): string[] {
  const sorted = [...new Set(edges.filter((edge) => Number.isFinite(edge)))].sort((a, b) => a - b);
  if (sorted.length < 1) throw new Error("Add at least one edge");
  const label = (value: number) => String(value);
  const buckets = [`Below ${label(sorted[0])}`];
  for (let index = 0; index < sorted.length - 1; index += 1) {
    buckets.push(`${label(sorted[index])} – ${label(sorted[index + 1])}`);
  }
  buckets.push(`${label(sorted[sorted.length - 1])} or above`);
  return buckets;
}

export function dateBuckets(days: string[]): string[] {
  const sorted = [...new Set(days.map((day) => day.trim()).filter(Boolean))].sort();
  if (sorted.some((day) => !/^\d{4}-\d{2}-\d{2}$/.test(day))) throw new Error("Dates use YYYY-MM-DD");
  if (sorted.length < 1) throw new Error("Add at least one date");
  const buckets = [`Before ${sorted[0]}`];
  for (let index = 0; index < sorted.length - 1; index += 1) {
    buckets.push(`${sorted[index]} – ${sorted[index + 1]}`);
  }
  buckets.push(`${sorted[sorted.length - 1]} or later`);
  return buckets;
}

export function brierScore(rows: { forecast: number; outcome: number }[]): number | null {
  if (!rows.length) return null;
  const total = rows.reduce((sum, row) => sum + (row.forecast - row.outcome) ** 2, 0);
  return total / rows.length;
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function previousUtcDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/** First trade of a new UTC day extends a streak that touched yesterday, otherwise it restarts. */
export function nextStreak(previous: number, lastOn: string | null, today: string): { streak: number; award: boolean } {
  if (lastOn === today) return { streak: Math.max(1, previous), award: false };
  if (lastOn === previousUtcDay(today)) return { streak: Math.max(1, previous) + 1, award: true };
  return { streak: 1, award: true };
}

/** A saved market is worth a ping when the traded probability moves by 10 points or more. */
export function shouldAlertSaver(before: number, after: number): boolean {
  return Math.abs(after - before) >= 0.1 - 1e-9;
}
