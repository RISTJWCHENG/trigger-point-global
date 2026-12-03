import { TradeError } from "./errors";

const hits = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit = 40, windowMs = 60_000) {
  const now = Date.now();
  const row = hits.get(key);
  if (!row || row.reset <= now) {
    hits.set(key, { count: 1, reset: now + windowMs });
    return;
  }
  row.count += 1;
  if (row.count > limit) throw new TradeError("Too many requests. Wait a minute and try again.", 429);
}

export function clientKey(request: Request, bucket: string) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return `${bucket}:${forwarded || "local"}`;
}
