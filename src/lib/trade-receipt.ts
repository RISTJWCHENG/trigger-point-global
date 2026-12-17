export type BuyReceipt = {
  shares: number;
  probAfter: number;
  balance: number | null;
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
  const tagged = parts.find((part) => part.startsWith("bal:"));
  const rawBalance = tagged?.slice(4).trim() ?? "";
  if (!rawBalance) return { shares, probAfter, balance: null };
  const balance = Number(rawBalance);
  return { shares, probAfter, balance: Number.isFinite(balance) ? balance : null };
}
