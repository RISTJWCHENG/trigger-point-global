"use client";

import Link from "next/link";
import { Avatar } from "./avatar";
import { TOPICS } from "@/lib/constants";
import { topicCopyKey } from "@/lib/i18n";
import { useI18n } from "./lang";
import { cn, formatCents, formatClose, formatPercent, formatTp, outcomeLabel, resolutionLabel, showsOutcomeBadge } from "@/lib/format";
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
  const headline = leader.probability;
  const shown = rows.slice(0, VISIBLE_ROWS);
  const hidden = rows.length - shown.length;
  const resolved = resolutionLabel(market.resolution, market.resolutionProb, market.answers, market.type);
  const binary = market.type === "BINARY";

  return (
    <article className={cn("surface rounded-[20px]", binary ? "p-4" : "p-5")} data-testid="market-card" data-slug={market.slug}>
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

      {binary ? (
        <BinaryBody market={market} resolved={resolved} yes={t("yes")} no={t("no")} chance={t("chance")} tpVol={t("tpVol")} trader={t("trader")} traders={t("traders")} closes={t("closes")} closed={t("closed")} />
      ) : (
        <MultiBody market={market} leader={leader} headline={headline} shown={shown} hidden={hidden} resolved={resolved} leadingLabel={t("leadingOutcome")} moreLabel={t("moreOutcomes")} tpVol={t("tpVol")} trader={t("trader")} traders={t("traders")} closes={t("closes")} closed={t("closed")} vote={t("vote")} trade={t("trade")} />
      )}
    </article>
  );
}

function BinaryBody({
  market,
  resolved,
  yes,
  no,
  chance,
  tpVol,
  trader,
  traders,
  closes,
  closed,
}: {
  market: Card;
  resolved: string | null;
  yes: string;
  no: string;
  chance: string;
  tpVol: string;
  trader: string;
  traders: string;
  closes: string;
  closed: string;
}) {
  const series = market.spark.length >= 2 ? market.spark : [market.probability, market.probability];
  return (
    <>
      <div className="mt-2.5 flex items-start justify-between gap-3">
        <Link href={`/market/${market.slug}`} className="line-clamp-3 min-w-0 flex-1 text-[17px] font-semibold leading-snug text-ink">
          {market.question}
        </Link>
        <div className="shrink-0 text-right">
          <div className="figure num text-[28px] font-semibold leading-none tracking-tight text-action">{formatPercent(market.probability)}</div>
          <div className="mt-1 text-[10px] font-medium uppercase tracking-wide text-muted">{chance}</div>
        </div>
      </div>
      <Sparkline values={series} />
      {resolved ? (
        <Link href={`/market/${market.slug}`} className="mt-3 block rounded-xl bg-pill px-3 py-2 text-center text-xs font-medium text-ink">
          {resolved}
        </Link>
      ) : (
        <div className="mt-3 flex gap-2">
          <Link href={`/market/${market.slug}?side=YES`} className="flex h-12 flex-1 items-center justify-between rounded-xl bg-yesTint px-4 text-sm font-medium text-yes hover:bg-[var(--yes-hover)]" data-testid={`card-yes-${market.slug}`}>
            <span>{yes}</span>
            <span className="num text-base font-semibold">{formatCents(market.probability)}</span>
          </Link>
          <Link href={`/market/${market.slug}?side=NO`} className="flex h-12 flex-1 items-center justify-between rounded-xl bg-noTint px-4 text-sm font-medium text-no hover:bg-[var(--no-hover)]" data-testid={`card-no-${market.slug}`}>
            <span>{no}</span>
            <span className="num text-base font-semibold">{formatCents(1 - market.probability)}</span>
          </Link>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">
        <span className="num">{formatTp(market.volume)}</span> {tpVol}
        <span> · </span>
        <span className="num">{market.traders}</span> {market.traders === 1 ? trader : traders}
        <span> · </span>
        {formatClose(market.closeAt, new Date(), { closes, closed })}
      </p>
    </>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.02, max - min);
  const width = 320;
  const height = 80;
  const d = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - 8 - ((value - min) / span) * (height - 16);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-20 w-full" preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="var(--yes)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function MultiBody({
  market,
  leader,
  headline,
  shown,
  hidden,
  resolved,
  leadingLabel,
  moreLabel,
  tpVol,
  trader,
  traders,
  closes,
  closed,
  vote,
  trade,
}: {
  market: Card;
  leader: Row;
  headline: number;
  shown: Row[];
  hidden: number;
  resolved: string | null;
  leadingLabel: string;
  moreLabel: string;
  tpVol: string;
  trader: string;
  traders: string;
  closes: string;
  closed: string;
  vote: string;
  trade: string;
}) {
  return (
    <>
      <Link href={`/market/${market.slug}`} className="mt-2.5 block line-clamp-3 text-[17px] font-semibold leading-snug text-ink">
        {market.question}
      </Link>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[color-mix(in_srgb,var(--action)_14%,var(--card))] px-3.5 py-3">
        <div className="min-w-0">
          <div className="text-[11px] text-muted">{leadingLabel}</div>
          <div className="mt-0.5 text-sm font-semibold leading-snug text-action">{leader.text}</div>
        </div>
        <div className="figure num shrink-0 text-[32px] font-semibold leading-none tracking-tight text-action">{formatPercent(headline)}</div>
      </div>

      <div className="mt-3 space-y-3">
        {shown.map((row) => {
          const lead = row.id === leader.id;
          return (
            <div key={row.id}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  {showsOutcomeBadge(row.text) && (
                    <span className={cn("inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-pill text-[11px] font-medium", lead ? "text-action" : "text-muted")} aria-hidden>
                      {(row.text.match(/[A-Za-z]/)?.[0] ?? row.text.charAt(0)).toUpperCase()}
                    </span>
                  )}
                  <span className={cn("min-w-0", lead ? "font-semibold text-action" : "text-ink")}>{row.text}</span>
                </span>
                <span className={cn("num shrink-0 font-semibold", lead ? "text-action" : "text-ink")}>{formatPercent(row.probability)}</span>
              </div>
              <div className={cn("mt-1.5 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--action)_12%,var(--pill))]", lead ? "h-2" : "h-1.5")}>
                <div
                  className={cn("h-full rounded-full", lead ? "bg-action" : "bg-[color-mix(in_srgb,var(--action)_42%,transparent)]")}
                  style={{ width: `${Math.max(2, Math.min(100, row.probability * 100))}%` }}
                />
              </div>
            </div>
          );
        })}
        {hidden > 0 && (
          <Link href={`/market/${market.slug}`} className="block text-sm text-secondary hover:text-ink">
            +{hidden} {moreLabel}
          </Link>
        )}
      </div>

      <div className="mt-3 flex items-center gap-3">
        <p className="min-w-0 flex-1 whitespace-nowrap text-[11px] leading-none text-muted">
          <span className="num">{formatTp(market.volume)}</span> {tpVol}
          <span> · </span>
          <span className="num">{market.traders}</span> {market.traders === 1 ? trader : traders}
          <span> · </span>
          {formatClose(market.closeAt, new Date(), { closes, closed })}
        </p>
        {resolved ? (
          <Link href={`/market/${market.slug}`} className="ml-auto shrink-0 rounded-xl bg-pill px-3 py-2 text-xs font-medium text-ink">
            {resolved}
          </Link>
        ) : (
          <Link href={`/market/${market.slug}`} className="btn-primary ml-auto h-9 shrink-0 rounded-xl px-3 text-[13px]">
            {market.type === "POLL" ? vote : trade} <span aria-hidden>↗</span>
          </Link>
        )}
      </div>
    </>
  );
}

function outcomeRows(market: Card, yes: string, no: string): Row[] {
  if (market.type === "BINARY" || market.answers.length === 0) {
    return [
      { id: "YES", text: yes, probability: market.probability },
      { id: "NO", text: no, probability: Math.max(0, 1 - market.probability) },
    ];
  }
  return market.answers.map((answer) => ({ id: answer.id, text: outcomeLabel(answer.text), probability: answer.probability }));
}

