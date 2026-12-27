import { binaryProbability, buyBinary, initialBinaryPool, sellBinary, type BinaryPool } from "./cpmm";

/** Independent submarkets use an even CPMM weight so YES and NO reconstruct from one reserve. */
export const INDEPENDENT_P = 0.5;

export function independentNoReserve(yesReserve: number, yesProb: number): number {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, yesProb));
  return (yesReserve * q) / (1 - q);
}

export function independentPool(yesReserve: number, yesProb: number): BinaryPool {
  if (!(yesReserve > 0) || !Number.isFinite(yesReserve)) {
    throw new Error("Independent pool is not open");
  }
  return { yes: yesReserve, no: independentNoReserve(yesReserve, yesProb), p: INDEPENDENT_P };
}

/**
 * Opens one binary submarket at `yesProb`. Weight stays 0.5, so the reserves
 * are unequal whenever the opening price is not 50%.
 */
export function initialIndependentPool(ante: number, yesProb: number): BinaryPool {
  if (!(ante > 0)) throw new Error("Liquidity must be positive");
  const opened = initialBinaryPool(ante, yesProb);
  const q = binaryProbability(opened);
  const yes = ante;
  return { yes, no: independentNoReserve(yes, q), p: INDEPENDENT_P };
}

export function buyIndependent(yesReserve: number, yesProb: number, outcome: "YES" | "NO", bet: number) {
  return buyBinary(independentPool(yesReserve, yesProb), outcome, bet);
}

export function sellIndependent(yesReserve: number, yesProb: number, outcome: "YES" | "NO", shares: number) {
  return sellBinary(independentPool(yesReserve, yesProb), outcome, shares);
}

export function encodeIndependentSide(answerId: string, outcome: "YES" | "NO"): string {
  return `${answerId}:${outcome}`;
}

export function parseIndependentSide(raw: string): { answerId: string; outcome: "YES" | "NO" } {
  const split = raw.lastIndexOf(":");
  if (split > 0) {
    const outcome = raw.slice(split + 1);
    if (outcome === "YES" || outcome === "NO") {
      return { answerId: raw.slice(0, split), outcome };
    }
  }
  return { answerId: raw, outcome: "YES" };
}
