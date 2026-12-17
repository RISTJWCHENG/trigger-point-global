"use client";

import Link from "next/link";
import { Avatar } from "./avatar";
import { TOPICS } from "@/lib/constants";
import { topicCopyKey } from "@/lib/i18n";
import { useI18n } from "./lang";
import { cn, formatPercent, formatTp, resolutionLabel } from "@/lib/format";
import type { MarketCard as Card } from "@/lib/types";

type Row = { id: string; text: string; probability: number };

const VISIBLE_ROWS = 4;

export function MarketCard({ market }: { market: Card; signedIn: boolean }) {
  const { t } = useI18n();
  const topic = TOPICS.find((item) => item.label === market.topic || item.id === market.topic.toLowerCase());
  const topicId = topic?.id ?? "all";
  const topicName = topic ? t(topicCopyKey(topic.id)) : market.topic;
  const rows = outcomeRows(market, t("yes"), t("no"));
  const leader = rows.reduce((best, row) => (row.probability > best.probability ? row : best), rows[0]);
  const headline = market.type === "BINARY" ? market.probability : leader.probability;
  const shown = rows.slice(0, VISIBLE_ROWS);
  const hidden = rows.length - shown.length;
  const resolved = resolutionLabel(market.resolution, market.resolutionProb, market.answers, market.type);

  return (
    <article className="surface rounded-[20px] p-5" data-testid="market-card" data-slug={market.slug}>
      <div className="flex min-w-0 items-center gap-2 text-[13px]">
        <Avatar name={market.creator.name} color={market.creator.avatarColor} size={26} />
        <Link href={`/profile/${market.creator.username}`} className="truncate font-semibold text-ink hover:underline">
          {market.creator.name}
        </Link>
        <span className="text-muted">·</span>
        <Link href={`/?topic=${topicId}&fy=0`} className="truncate text-muted hover:text-ink">
          {topicName}
        </Link>
      </div>

      <Link href={`/market/${market.slug}`} className="mt-2.5 block line-clamp-3 text-[17px] font-semibold leading-snug text-ink">
        {market.question}
      </Link>

      <div className="mt-4 flex items-end justify-between gap-4">
        <div>
          <div className="figure num text-[32px] font-semibold leading-none tracking-tight text-action">{formatPercent(headline)}</div>
          <div className="mt-1 text-xs text-muted">{t("marketProbability")}</div>
        </div>
        <div className="min-w-0 max-w-[58%] text-right">
          <div className="truncate text-sm font-semibold text-ink">{leader.text}</div>
          <div className="mt-1 text-xs text-muted">{t("leadingOutcome")}</div>
        </div>
      </div>

      <div className="mt-4 flex h-1.5 gap-1" aria-hidden>
        {rows.map((row) => (
          <div
            key={row.id}
            className={cn("h-full min-w-[3px] rounded-full", row.id === leader.id ? "bg-action" : "bg-pill")}
            style={{ flex: `${Math.max(row.probability, 0.015)} 1 0` }}
          />
        ))}
      </div>

      <div className="mt-2 divide-y divide-line">
        {shown.map((row) => {
          const lead = row.id === leader.id;
          return (
            <div key={row.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className={cn("min-w-0 truncate", lead ? "font-semibold text-action" : "text-ink")}>{row.text}</span>
              <span className={cn("num shrink-0", lead ? "font-semibold text-action" : "font-semibold text-ink")}>{formatPercent(row.probability)}</span>
            </div>
          );
        })}
        {hidden > 0 && (
          <Link href={`/market/${market.slug}`} className="block py-2 text-sm text-secondary hover:text-ink">
            +{hidden} {t("moreOutcomes")}
          </Link>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between gap-3 border-t border-line pt-3">
        <div className="min-w-0">
          <p className="text-sm text-ink">
            <span className="num font-semibold">{cardVolume(market.volume)}</span> {t("tpVol")}
            <span className="text-muted"> · </span>
            <span className="num font-semibold">{market.traders}</span> {market.traders === 1 ? t("trader") : t("traders")}
          </p>
          <p className="mt-0.5 text-xs text-muted">{closeLine(market.closeAt, t("closes"), t("closed"))}</p>
        </div>
        {resolved ? (
          <Link href={`/market/${market.slug}`} className="shrink-0 rounded-xl bg-pill px-3 py-2 text-xs font-medium text-ink">
            {resolved}
          </Link>
        ) : (
          <Link href={`/market/${market.slug}`} className="btn-primary h-9 shrink-0 rounded-xl px-3.5 text-sm">
            {market.type === "POLL" ? t("vote") : t("trade")} <span aria-hidden>↗</span>
          </Link>
        )}
      </div>
    </article>
  );
}

function outcomeRows(market: Card, yes: string, no: string): Row[] {
  if (market.type === "BINARY" || market.answers.length === 0) {
    return [
      { id: "YES", text: yes, probability: market.probability },
      { id: "NO", text: no, probability: Math.max(0, 1 - market.probability) },
    ];
  }
  return market.answers.map((answer) => ({ id: answer.id, text: answer.text, probability: answer.probability }));
}

function cardVolume(value: number) {
  if (!Number.isFinite(value)) return "—";
  const n = Math.abs(value) < 0.005 ? 0 : value;
  if (n >= 10_000) return formatTp(n, "compact");
  return Math.round(n).toLocaleString("en-US");
}

function closeLine(iso: string, closes: string, closed: string) {
  const date = new Date(iso);
  const label = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
  const word = date.getTime() < Date.now() ? closed : closes;
  return `${word} ${label} · UTC`;
}
