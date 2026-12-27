/** Treat sub-cent dust as zero so the UI never shows -0.00. */
export function normalizeMoney(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) < 0.005) return 0;
  return value;
}

export function formatTp(value: number, mode: "exact" | "compact" = "exact"): string {
  if (!Number.isFinite(value)) return "—";
  const normalized = normalizeMoney(value);
  const sign = normalized < 0 ? "-" : "";
  const abs = Math.abs(normalized);
  if (mode === "compact") {
    if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `${sign}${(abs / 1000).toFixed(1)}k`;
  }
  if (abs >= 1000) {
    return `${sign}${abs.toLocaleString("en-US", { maximumFractionDigits: abs >= 10000 ? 0 : 2, minimumFractionDigits: 0 })}`;
  }
  return `${sign}${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatSignedTp(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const normalized = normalizeMoney(value);
  const prefix = normalized > 0 ? "+" : normalized < 0 ? "−" : "";
  return `${prefix}${formatTp(Math.abs(normalized))}`;
}

/** Show a stored money bucket in full, with a dollar sign and an en dash. Other labels stay as written. */
export function outcomeLabel(text: string): string {
  const raw = text.trim();
  const money = String.raw`\d{1,3}(?:,\d{3})+`;
  const under = raw.match(new RegExp(`^(Under|Below)\\s+(${money})$`, "i"));
  if (under) return `${under[1][0].toUpperCase()}${under[1].slice(1).toLowerCase()} $${under[2]}`;
  const range = raw.match(new RegExp(`^(${money})\\s+(?:to|–|-)\\s+(${money})$`, "i"));
  if (range) return `$${range[1]} – $${range[2]}`;
  const more = raw.match(new RegExp(`^(${money})\\s+or more$`, "i"));
  if (more) return `$${more[1]} or more`;
  return text;
}

/** Name outcomes get an initial badge. Numeric buckets and ranges do not. */
export function showsOutcomeBadge(text: string): boolean {
  const raw = text.trim();
  if (!raw) return false;
  if (/^(under|below|before|over|above)\b/i.test(raw)) return false;
  if (/\bor (above|more|later)\b/i.test(raw)) return false;
  if (raw.startsWith("$")) return false;
  if (/^\d/.test(raw)) return false;
  if (/\d/.test(raw) && /(?:to|–|-)/i.test(raw)) return false;
  return true;
}

export function formatPercent(prob: number, digits = 0): string {
  if (!Number.isFinite(prob)) return "—";
  const pct = prob * 100;
  if (pct > 0 && pct < 0.5 && digits === 0) return "<1%";
  if (pct > 99.5 && pct < 100 && digits === 0) return ">99%";
  return `${pct.toFixed(digits)}%`;
}

export function formatCents(price: number): string {
  if (!Number.isFinite(price)) return "—";
  const cents = price * 100;
  if (cents >= 10) return `${cents.toFixed(0)}¢`;
  return `${cents.toFixed(1)}¢`;
}

export function formatShares(shares: number): string {
  if (!Number.isFinite(shares)) return "—";
  if (Math.abs(shares) >= 100) {
    return shares.toLocaleString("en-US", { maximumFractionDigits: 1 });
  }
  return shares.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatClose(iso: string | Date, now = new Date(), words?: { closes?: string; closed?: string; locale?: string }): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  const diff = date.getTime() - now.getTime();
  const past = diff < 0;
  const abs = Math.abs(diff);
  const hour = 3_600_000;
  const day = 86_400_000;
  if (abs < hour) return past ? "Closed just now" : "Closes soon";
  if (abs < day) {
    const hours = Math.round(abs / hour);
    return past ? `Closed ${hours}h ago` : `Closes in ${hours}h`;
  }
  const days = Math.round(abs / day);
  if (days < 45) return past ? `Closed ${days}d ago` : `Closes in ${days}d`;
  const label = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
  const closes = words?.closes ?? "Closes";
  const closed = words?.closed ?? "Closed";
  return past ? `${closed} ${label} UTC` : `${closes} ${label} UTC`;
}

export function formatDateTime(iso: string | Date | number): string {
  const date = typeof iso === "string" || typeof iso === "number" ? new Date(iso) : iso;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Compact comment age: just now, 5m, 1h, 3d, 1mo, 1y. */
export function formatCommentTime(iso: string | Date | number, now = Date.now()): string {
  const then = typeof iso === "number" ? iso : new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const diff = Math.max(0, now - then);
  if (diff < 45_000) return "just now";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(diff / 86_400_000);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  return `${Math.max(1, Math.floor(days / 365))}y`;
}

export function formatDay(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function resolutionLabel(
  resolution: string | null,
  resolutionProb: number | null,
  answers: { id: string; text: string }[],
  type: "BINARY" | "MULTIPLE" | "POLL" | "NUMERIC" | "INDEPENDENT" | "SCALAR",
): string | null {
  if (!resolution) return null;
  if (resolution === "YES") return "Resolved YES";
  if (resolution === "NO") return "Resolved NO";
  if (resolution === "CANCEL") return "Cancelled";
  if (resolution === "MKT") {
    if (type === "MULTIPLE" || type === "NUMERIC") return "Resolved to a split";
    return `Resolved ${formatPercent(resolutionProb ?? 0)}`;
  }
  if (resolution === "SCALAR") return "Resolved";
  if (resolution === "INDEPENDENT" || resolution === "INDEP") return "Resolved independently";
  const answer = answers.find((item) => item.id === resolution);
  return answer ? `Resolved · ${answer.text}` : "Resolved";
}

export function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || "market";
}

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function uid(prefix = ""): string {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 18);
  return prefix ? `${prefix}_${id}` : id;
}
