export type BuyReceipt = {
  shares: number;
  probAfter: number;
  balance: number | null;
  trading: number | null;
};

/**
 * Binary receipts are `shares|probability` or `shares|probability|bal:<balance>`.
 * Choice receipts keep the answer label in the middle: `shares|probability|label|bal:<balance>`.
 * A label that happens to be numeric is not a balance. Only a `bal:` field is.
 */
export function parseBuyReceipt(raw: string): BuyReceipt {
  const parts = raw.split("|");
  const shares = Number(parts[0]);
  const probAfter = Number(parts[1]);
  const balance = taggedNumber(parts, "bal:");
  const trading = taggedNumber(parts, "tbal:");
  return { shares, probAfter, balance, trading };
}

function taggedNumber(parts: string[], prefix: string): number | null {
  const tagged = parts.find((part) => part.startsWith(prefix));
  const raw = tagged?.slice(prefix.length).trim() ?? "";
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}
