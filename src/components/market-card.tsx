"use client";

import Link from "next/link";
import { Avatar } from "./avatar";
import { TOPICS } from "@/lib/constants";
import { topicCopyKey } from "@/lib/i18n";
import { useI18n } from "./lang";
import { cn, formatClose, formatPercent, formatTp, outcomeLabel, resolutionLabel } from "@/lib/format";
import type { MarketCard as Card } from "@/lib/types";

type Row = { id: string; text: string; probability: number };
type Kind = "binary" | "categorical" | "independent" | "scalar" | "poll";

const TOP_ROWS = 3;
const BAR_COUNT = 6;

export function MarketCard({ market }: { market: Card; signedIn: boolean }) {
  const { t } = useI18n();
  const topic = TOPICS.find((item) => item.label === market.topic || item.id === market.topic.toLowerCase());
  const topicId = topic?.id ?? "all";
  const topicName = topic ? t(topicCopyKey(topic.id)) : market.topic;
  const kind = presentation(market.type);
  const ranked = [...outcomeRows(market)].sort((a, b) => b.probability - a.probability);
  const leader = ranked[0];
  const shown = ranked.slice(0, TOP_ROWS);
  const hidden = Math.max(0, ranked.length - shown.length);
  const resolved = resolutionLabel(market.resolution, market.resolutionProb, market.answers, market.type === "INDEPENDENT" || market.type === "SCALAR" ? "MULTIPLE" : market.type);

  return (
    <article className="surface flex h-full flex-col rounded-[20px] p-4" data-testid="market-card" data-slug={market.slug}>
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <Link href={`/?topic=${topicId}&fy=0`} className="flex min-w-0 items-center gap-2 font-semibold text-ink">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink" aria-hidden />
          <span className="truncate">{topicName}</span>
        </Link>
        <span className="flex shrink-0 items-center gap-1.5 text-ink">
          <ClockIcon />
          <span className="font-semibold">{daysLeft(market.closeAt)}</span>
          <span className="text-muted">({closePhrase(market.closeAt, t("closes"), t("closed"))})</span>
        </span>
      </div>

      <div className="mt-2.5 flex min-h-0 flex-1 flex-col">
        <Link href={`/market/${market.slug}`} className="line-clamp-3 text-[17px] font-semibold leading-snug text-ink">
          {market.question}
        </Link>
        {kind === "binary" ? (
          <BinaryBody market={market} yes={t("yes")} no={t("no")} label={t("currentProbability")} />
        ) : kind === "scalar" && market.scalar ? (
          <ScalarBody scalar={market.scalar} />
        ) : (
          <ChoiceBody
            market={market}
            leader={leader}
            shown={shown}
            hidden={hidden}
            heading={kind === "independent" ? t("highestProbability") : t("leadingOutcome")}
            caption={kind === "independent" ? t("multipleWinners") : kind === "poll" ? t("pollCard") : t("singleWinner")}
            moreLabel={t("moreAnswers")}
          />
        )}
        <CardFooter market={market} resolved={resolved} kind={kind} trade={t("trade")} vote={t("vote")} />
      </div>
    </article>
  );
}

function BinaryBody({ market, yes, no, label }: { market: Card; yes: string; no: string; label: string }) {
  const series = market.spark.length >= 2 ? market.spark : [market.probability, market.probability];
  const yesPct = formatPercent(market.probability);
  const noPct = formatPercent(Math.max(0, 1 - market.probability));
  return (
    <>
      <Panel label={label} sub={yes} value={yesPct} />
      <Sparkline values={series} />
      <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted">
        <span>
          {yes} {yesPct} · {no} {noPct}
        </span>
        <span>{tSafe("7D trend")}</span>
      </div>
    </>
  );
}

function tSafe(text: string) {
  return text;
}

function ChoiceBody({
  market,
  leader,
  shown,
  hidden,
  heading,
  caption,
  moreLabel,
}: {
  market: Card;
  leader: Row | undefined;
  shown: Row[];
  hidden: number;
  heading: string;
  caption: string;
  moreLabel: string;
}) {
  if (!leader) return null;
  return (
    <>
      <Panel label={heading} sub={leader.text} value={formatPercent(leader.probability)} />
      <div className="mt-3 space-y-2">
        {shown.map((row) => (
          <div key={row.id} className="relative h-[30px] overflow-hidden rounded-lg bg-pill">
            <div className="absolute inset-y-0 left-0 rounded-lg" style={{ width: `${Math.max(row.probability > 0 ? 2 : 0, Math.min(100, row.probability * 100))}%`, background: `var(--bar-${barSlot(row.id)})` }} />
            <div className="relative flex h-full items-center justify-between gap-3 px-3 text-sm">
              <span className="min-w-0 truncate font-medium text-ink">{row.text}</span>
              <span className="num shrink-0 font-semibold text-ink">{formatPercent(row.probability)}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted">
        {hidden > 0 ? (
          <Link href={`/market/${market.slug}`} className="hover:text-ink">
            +{hidden} {moreLabel} ›
          </Link>
        ) : (
          <span />
        )}
        <span>{caption}</span>
      </div>
    </>
  );
}

function ScalarBody({ scalar }: { scalar: NonNullable<Card["scalar"]> }) {
  const span = Math.max(1e-9, scalar.high - scalar.low);
  const ratio = Math.min(1, Math.max(0, (scalar.estimate - scalar.low) / span));
  const value = `${trimNumber(scalar.estimate)}${scalar.unit}`;
  return (
    <>
      <Panel label="Implied estimate" sub={scalar.label} value={value} />
      <div className="mt-4">
        <div className="text-xs text-muted">Settlement range</div>
        <div className="relative mt-6 h-7">
          <div className="absolute left-0 right-0 top-3 h-1.5 rounded-full bg-pill" />
          <div className="absolute left-0 top-3 h-1.5 rounded-full bg-[color-mix(in_srgb,var(--action)_55%,var(--card))]" style={{ width: `${ratio * 100}%` }} />
          <div className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${ratio * 100}%` }}>
            <span className="num text-xs font-semibold text-action">{value}</span>
            <span className="mt-0.5 h-3 w-px bg-action" />
            <span className="h-3 w-3 rounded-full border-2 border-card bg-action" />
          </div>
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-muted">
          <span>{trimNumber(scalar.low)}{scalar.unit}</span>
          <span>{trimNumber(scalar.high)}{scalar.unit}</span>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-muted">
        <span>Linear payout</span>
        <span>Continuous value</span>
      </div>
    </>
  );
}

function Panel({ label, sub, value }: { label: string; sub: string; value: string }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[color-mix(in_srgb,var(--action)_14%,var(--card))] px-3.5 py-3">
      <div className="min-w-0">
        <div className="text-[11px] text-muted">{label}</div>
        <div className="mt-0.5 text-sm font-semibold leading-snug text-action">{sub}</div>
      </div>
      <div className="figure num shrink-0 text-[32px] font-semibold leading-none tracking-tight text-action">{value}</div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.02, max - min);
  const width = 320;
  const height = 140;
  const d = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * width;
      const y = height - 12 - ((value - min) / span) * (height - 24);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-2 h-[140px] w-full" preserveAspectRatio="none" aria-hidden>
      <path d={d} fill="none" stroke="var(--yes)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function CardFooter({ market, resolved, kind, trade, vote }: { market: Card; resolved: string | null; kind: Kind; trade: string; vote: string }) {
  return (
    <div className="mt-auto flex items-center gap-2 pt-3">
      <Avatar name={market.creator.name} color={market.creator.avatarColor} size={22} />
      <span className="flex items-center gap-1 text-[11px] text-secondary">
        <BarsIcon />
        <span className="num">{formatTp(market.volume)} TP</span>
      </span>
      <span className="flex items-center gap-1 text-[11px] text-secondary">
        <PeopleIcon />
        <span className="num">{market.traders}</span>
      </span>
      <span className="ml-auto shrink-0 rounded-full border border-line px-2.5 py-1 text-[11px] text-secondary">{typePill(kind)}</span>
      {resolved ? (
        <Link href={`/market/${market.slug}`} className="shrink-0 rounded-xl bg-pill px-3 py-2 text-xs font-medium text-ink">
          {resolved}
        </Link>
      ) : (
        <Link href={`/market/${market.slug}`} className="btn-primary h-8 shrink-0 rounded-lg px-3 text-[13px]">
          {market.type === "POLL" ? vote : trade} <span aria-hidden>↗</span>
        </Link>
      )}
    </div>
  );
}

function typePill(kind: Kind) {
  if (kind === "binary") return "Binary";
  if (kind === "independent") return "Independent";
  if (kind === "scalar") return "Scalar";
  if (kind === "poll") return "Poll";
  return "Categorical";
}

function presentation(type: Card["type"]): Kind {
  if (type === "BINARY") return "binary";
  if (type === "INDEPENDENT") return "independent";
  if (type === "SCALAR") return "scalar";
  if (type === "POLL") return "poll";
  return "categorical";
}

function outcomeRows(market: Card): Row[] {
  if (market.type === "BINARY" || market.answers.length === 0) {
    return [{ id: "YES", text: "Yes", probability: market.probability }];
  }
  return market.answers.map((answer) => ({ id: answer.id, text: outcomeLabel(answer.text), probability: answer.probability }));
}

function barSlot(id: string) {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 33 + id.charCodeAt(index)) >>> 0;
  return (hash % BAR_COUNT) + 1;
}

function daysLeft(iso: string) {
  const diff = new Date(iso).getTime() - Date.now();
  if (diff < 0) return "Closed";
  return `${Math.max(0, Math.round(diff / 86_400_000))}d left`;
}

function closePhrase(iso: string, closes: string, closed: string) {
  const date = new Date(iso);
  const label = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
  return `${date.getTime() < Date.now() ? closed : closes} ${label}`;
}

function trimNumber(value: number) {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function ClockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 2" strokeLinecap="round" />
    </svg>
  );
}

function BarsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M5 19V10M12 19V5M19 19v-7" strokeLinecap="round" />
    </svg>
  );
}

function PeopleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="9" cy="9" r="3" />
      <path d="M4 19c.6-2.4 2.4-4 5-4s4.4 1.6 5 4" strokeLinecap="round" />
      <circle cx="17" cy="9" r="2" />
      <path d="M16 15c1.6.3 2.8 1.4 3.4 3" strokeLinecap="round" />
    </svg>
  );
}
