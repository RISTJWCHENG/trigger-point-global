export type ScalarBounds = {
  low: number;
  high: number;
  label: string;
  unit: string;
};

export const SCALAR_LOW_ID = "bound-low";
export const SCALAR_HIGH_ID = "bound-high";

export function parseScalarNote(note: string | null | undefined): ScalarBounds | null {
  if (!note) return null;
  const parts = note.split("|");
  if (parts.length < 4) return null;
  const low = Number(parts[parts.length - 2]);
  const high = Number(parts[parts.length - 1]);
  if (!Number.isFinite(low) || !Number.isFinite(high) || !(high > low)) return null;
  return {
    label: parts[0] || "Value",
    unit: parts[1] || "",
    low,
    high,
  };
}

export function formatScalarNote(bounds: ScalarBounds): string {
  return `${bounds.label || "Value"}|${bounds.unit}|${bounds.low}|${bounds.high}`;
}

export function scalarEstimate(longProb: number, low: number, high: number): number {
  const p = Math.min(1, Math.max(0, longProb));
  return low + p * (high - low);
}

export function scalarLongProb(estimate: number, low: number, high: number): number {
  if (!(high > low)) throw new Error("scalar bounds must have the high bound above the low bound");
  return Math.min(1, Math.max(0, (estimate - low) / (high - low)));
}

export function scalarBoundsFromAnswers(
  answers: { id: string; text: string; pool: number; probability: number }[],
): ScalarBounds | null {
  const low = answers.find((answer) => answer.id === SCALAR_LOW_ID);
  const high = answers.find((answer) => answer.id === SCALAR_HIGH_ID);
  if (!low || !high || !(high.pool > low.pool)) return null;
  return { low: low.pool, high: high.pool, label: low.text || "Value", unit: high.text || "" };
}

export function isScalarBoundAnswer(id: string): boolean {
  return id === SCALAR_LOW_ID || id === SCALAR_HIGH_ID;
}

export function formatScalarValue(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const abs = Math.abs(value);
  if (abs >= 1000) return `${(value / 1000).toFixed(abs >= 10000 ? 1 : 2).replace(/\.0+$/, "").replace(/(\.\d)0$/, "$1")}k`;
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/\.?0+$/, "");
}

/** Number plus unit. Percent stays glued (`7.11%`); words and currencies take a space (`7.11 launches`, `150.5k USD`). */
export function formatScalarMeasure(value: number, unit: string): string {
  const amount = formatScalarValue(value);
  const suffix = unit.trim();
  if (!suffix) return amount;
  if (suffix === "%") return `${amount}%`;
  return `${amount} ${suffix}`;
}

export function scalarSideLabel(outcome: string): string {
  if (outcome === "YES" || outcome === "Higher" || outcome === "LONG") return "Higher";
  if (outcome === "NO" || outcome === "Lower" || outcome === "SHORT") return "Lower";
  return outcome;
}
