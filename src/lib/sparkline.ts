/** Binary YES prices are fractions in 0–1, the same unit the market shard stores on each point. */

const WEEK_MS = 7 * 86_400_000;
const HEIGHT = 140;
const PAD = 12;

export function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Last 7 days of `{ t, p }` points from `activity`. `t` is milliseconds.
 * A missing or single point becomes a flat line at the current probability.
 */
export function binarySpark(points: { t: number; p: number }[], probability: number, now = Date.now()): number[] {
  const current = clampProbability(probability);
  const start = now - WEEK_MS;
  const ordered = points
    .filter((point) => Number.isFinite(point.t) && Number.isFinite(point.p))
    .sort((a, b) => a.t - b.t);
  const recent = ordered.filter((point) => point.t >= start).map((point) => clampProbability(point.p));
  const anchor = [...ordered].reverse().find((point) => point.t < start);
  const values = anchor ? [clampProbability(anchor.p), ...recent] : recent;
  if (values.length === 0) return [current, current];
  if (Math.abs(values[values.length - 1] - current) > 1e-6) values.push(current);
  if (values.length === 1) return [values[0], values[0]];
  return values;
}

/** Y in a 140px chart. 0 sits on the bottom pad and 1 sits on the top pad. */
export function sparkY(probability: number, height = HEIGHT, pad = PAD): number {
  const value = clampProbability(probability);
  return height - pad - value * (height - pad * 2);
}

export function sparkPath(values: number[], width = 320, height = HEIGHT): string {
  const series = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  return series
    .map((value, index) => {
      const x = (index / Math.max(1, series.length - 1)) * width;
      const y = sparkY(value, height);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}
