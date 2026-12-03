export const DISPUTE_WINDOW_MS = 48 * 3_600_000;

export function marketPhase(closeAt: Date | string, resolution: string | null, now = Date.now()): "open" | "awaiting" | "resolved" {
  if (resolution) return "resolved";
  if (new Date(closeAt).getTime() <= now) return "awaiting";
  return "open";
}

export function disputeWindowOpen(resolvedAt: Date | string | null, now = Date.now()): boolean {
  if (!resolvedAt) return false;
  const elapsed = now - new Date(resolvedAt).getTime();
  return elapsed >= 0 && elapsed <= DISPUTE_WINDOW_MS;
}

export function priceImpactPoints(before: number, after: number): number {
  return Math.round((after - before) * 1000) / 10;
}
