"use client";

import Link from "next/link";
import { Avatar } from "./avatar";
import { TOPICS } from "@/lib/constants";
import { topicCopyKey } from "@/lib/i18n";
import { useI18n } from "./lang";
import { cn, formatClose, formatPercent, formatTp, outcomeLabel, resolutionLabel } from "@/lib/format";
import { barSlots } from "@/lib/bar-palette";
import { sparkPath } from "@/lib/sparkline";
import { formatScalarMeasure } from "@/lib/scalar";
import { prefetchMarket } from "@/lib/market-nav";
import type { MarketCard as Card } from "@/lib/types";

type Row = { id: string; text: string; probability: number };
type Kind = "binary" | "categorical" | "independent" | "scalar" | "poll";

const TOP_ROWS = 3;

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
    <article
      className="group surface flex h-full flex-col rounded-[12px] p-3 transition-colors duration-150 hover:border-[var(--card-hover-border)]"
      data-testid="market-card"
      data-slug={market.slug}
      onPointerEnter={() => prefetchMarket(market.slug)}
      onPointerDown={() => prefetchMarket(market.slug)}
      onFocusCapture={() => prefetchMarket(market.slug)}
    >
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <Link href={`/?topic=${topicId}&fy=0`} className="flex min-w-0 items-center gap-1.5 font-normal text-ink">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink" aria-hidden />
          <span className="truncate">{topicName}</span>
        </Link>
        <span className="flex shrink-0 items-center gap-1 text-ink">
          <ClockIcon />
          <span className="font-normal">{daysLeft(market.closeAt)}</span>
          <span className="font-normal text-muted">({closePhrase(market.closeAt, t("closes"), t("closed"))})</span>
        </span>
      </div>

      <div className="mt-2 flex min-h-0 flex-1 flex-col">
        <Link href={`/market/${market.slug}`} className="card-title block h-[4.2em] min-h-[4.2em] line-clamp-3 text-[15px] font-normal leading-[1.4] text-ink transition-colors duration-150 group-hover:text-[var(--card-hover-title)]">
          {market.question}
        </Link>
        {kind === "binary" ? (
          <BinaryBody market={market} yes={t("yes")} no={t("no")} label={t("currentProbability")} />
        ) : kind === "scalar" ? (
          market.scalar ? <ScalarBody scalar={market.scalar} /> : <ScalarPending estimate={market.probability} />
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
      <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-muted">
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
      <div className="mt-2 space-y-1">
        {shown.map((row, index) => (
          <div key={row.id} className="relative h-[24px] overflow-hidden rounded-[4px]" style={{ background: "var(--bar-track, var(--pill))" }}>
            <div className="absolute inset-y-0 left-0 rounded-[4px]" style={{ width: `${Math.max(row.probability > 0 ? 2 : 0, Math.min(100, row.probability * 100))}%`, background: `var(--bar-${barSlots(market.slug || market.question)[index]})` }} />
            <div className="relative flex h-full items-center justify-between gap-2 px-2.5 text-[12px]">
              <span className="min-w-0 truncate font-medium text-ink">{row.text}</span>
              <span className="num shrink-0 font-bold text-ink">{formatPercent(row.probability)}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-muted">
        <Link href={`/market/${market.slug}`} className="hover:text-ink">
          +{hidden} {moreLabel} ›
        </Link>
        <span>{caption}</span>
      </div>
    </>
  );
}

function ScalarPending({ estimate }: { estimate: number }) {
  return <Panel label="Implied estimate" sub="Value" value={formatScalarMeasure(estimate, "")} />;
}

function ScalarBody({ scalar }: { scalar: NonNullable<Card["scalar"]> }) {
  const span = Math.max(1e-9, scalar.high - scalar.low);
  const ratio = Math.min(1, Math.max(0, (scalar.estimate - scalar.low) / span));
  const value = formatScalarMeasure(scalar.estimate, scalar.unit);
  return (
    <>
      <Panel label="Implied estimate" sub={scalar.label} value={value} />
      <div className="mt-3">
        <div className="text-[11px] text-muted">Settlement range</div>
        <div className="relative mt-1 h-12">
          <div className="absolute left-0 right-0 top-[26px] h-1.5 rounded-full bg-pill" />
          <div className="absolute left-0 top-[26px] h-1.5 rounded-full" style={{ width: `${ratio * 100}%`, background: "color-mix(in srgb, var(--figure) 70%, var(--card))" }} />
          <div className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${ratio * 100}%` }}>
            <span className="num text-[11px] font-semibold leading-none" style={{ color: "var(--figure)" }}>{value}</span>
            <span className="mt-1 h-2.5 w-px" style={{ background: "var(--figure)" }} />
            <span className="h-2.5 w-2.5 rounded-full border-2 border-card" style={{ background: "var(--figure)" }} />
          </div>
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-muted">
          <span>{formatScalarMeasure(scalar.low, scalar.unit)}</span>
          <span>{formatScalarMeasure(scalar.high, scalar.unit)}</span>
        </div>
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted">
        <span>Linear payout</span>
        <span>Continuous value</span>
      </div>
    </>
  );
}

function Panel({ label, sub, value }: { label: string; sub: string; value: string }) {
  return (
    <div className="mt-2 flex items-center justify-between gap-3 rounded-[6px] bg-[color-mix(in_srgb,var(--figure)_10%,var(--card))] px-3 py-2">
      <div className="min-w-0">
        <div className="text-[11px] text-muted">{label}</div>
        <div className="mt-0.5 text-[13px] font-semibold leading-snug text-ink">{sub}</div>
      </div>
      <div className="num shrink-0 text-[23px] font-semibold leading-none tracking-tight" style={{ color: "var(--figure)" }}>{value}</div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  return (
    <svg viewBox="0 0 320 140" className="mt-1 h-[108px] w-full" preserveAspectRatio="none" aria-hidden>
      <path d={sparkPath(values)} fill="none" stroke="var(--spark)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function CardFooter({ market, resolved, kind, trade, vote }: { market: Card; resolved: string | null; kind: Kind; trade: string; vote: string }) {
  return (
    <div className="mt-auto flex items-center gap-1.5 pt-2">
      <Avatar name={market.creator.name} color={market.creator.avatarColor} size={20} />
      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-muted">
        <BarsIcon />
        <span className="num">{formatTp(market.volume)} TP</span>
      </span>
      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-muted">
        <PeopleIcon />
        <span className="num">{market.traders}</span>
      </span>
      <span className="ml-auto inline-flex h-[28px] shrink-0 items-center justify-center rounded-[6px] border bg-card px-2.5 text-[12px] font-medium text-ink" style={{ borderColor: "color-mix(in srgb, var(--ink) 22%, var(--line))" }}>{typePill(kind)}</span>
      {resolved ? (
        <Link href={`/market/${market.slug}`} className="inline-flex h-[28px] shrink-0 items-center justify-center rounded-[6px] border px-2.5 text-[12px] font-medium text-ink" style={{ borderColor: "color-mix(in srgb, var(--ink) 22%, var(--line))" }}>
          {resolved}
        </Link>
      ) : (
        <Link href={`/market/${market.slug}`} className="inline-flex h-[28px] shrink-0 items-center justify-center rounded-[6px] px-2.5 text-[12px] font-medium" style={{ background: "var(--trade)", color: "var(--trade-ink)" }}>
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

function ClockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 2" strokeLinecap="round" />
    </svg>
  );
}

function BarsIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path d="M5 19V10M12 19V5M19 19v-7" strokeLinecap="round" />
    </svg>
  );
}

function PeopleIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="9" cy="9" r="3" />
      <path d="M4 19c.6-2.4 2.4-4 5-4s4.4 1.6 5 4" strokeLinecap="round" />
      <circle cx="17" cy="9" r="2" />
      <path d="M16 15c1.6.3 2.8 1.4 3.4 3" strokeLinecap="round" />
    </svg>
  );
}
