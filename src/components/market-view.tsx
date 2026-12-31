"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useViewportClamp } from "./viewport-clamp";
import { Avatar } from "./avatar";
import { CommentThread } from "./comment-thread";
import { BetPanel } from "./bet-panel";
import { filterChartPoints, ProbChart, type ChartFrame } from "./prob-chart";
import { RichText } from "./rich-text";
import { parseMarkdown } from "@/lib/markdown";
import { embedSnippet } from "@/lib/related";
import { marketBrief, resolutionConfidence } from "@/lib/brief";
import { disputeWindowOpen, marketPhase } from "@/lib/lifecycle";
import { useI18n } from "./lang";
import { topicCopyKey } from "@/lib/i18n";
import { useToast } from "./shell";
import { TOPICS } from "@/lib/constants";
import { postJson } from "@/lib/client";
import { cn, formatClose, formatDateTime, formatPercent, formatShares, formatTp, resolutionLabel } from "@/lib/format";
import { formatScalarMeasure, formatScalarValue, scalarChartValue, scalarLongProb, scalarTicks, tradeOutcomeLabel } from "@/lib/scalar";
import type { MarketDetail } from "@/lib/types";
import type { ShellUser as Session } from "./shell";

export function MarketView({ market, user, initialOutcome }: { market: MarketDetail; user: Session | null; initialOutcome?: "YES" | "NO" }) {
  const { t, lang } = useI18n();
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    if (initialOutcome !== "YES" && initialOutcome !== "NO") return;
    if (window.matchMedia("(max-width: 1023px)").matches) setSheet(true);
  }, [initialOutcome]);
  const [answerId, setAnswerId] = useState(
    [...market.answers].sort((a, b) => b.probability - a.probability)[0]?.id ?? "",
  );
  const [chartFrame, setChartFrame] = useState<ChartFrame>("ALL");
  const [alertOpen, setAlertOpen] = useState(false);
  const topic = TOPICS.find((item) => item.label === market.topic || item.id === market.topic.toLowerCase());
  const topicId = topic?.id ?? "all";
  const resolved = resolutionLabel(market.resolution, market.resolutionProb, market.answers, market.type);
  const phase = marketPhase(market.closeAt, market.resolution);
  const canResolve = Boolean(user && user.id === market.creatorId && !market.resolution);
  const blocked = Boolean(user && market.creatorBlocked && user.id === market.creatorId);
  const [subsidyOpen, setSubsidyOpen] = useState(false);
  const [echo, setEcho] = useState<{ probability: number; answerId?: string; answers?: { id: string; probability: number }[]; estimate?: number } | null>(null);
  const [tradingBalance, setTradingBalance] = useState<number | null>(null);
  useEffect(() => {
    if (!user) {
      setTradingBalance(null);
      return;
    }
    let cancelled = false;
    void fetch("/api/trading-balance")
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { trading?: number | null };
      })
      .then((data) => {
        if (!cancelled && typeof data?.trading === "number") setTradingBalance(data.trading);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user, market.slug, market.probability]);
  const echoedAnswers = useMemo(() => {
    if (echo?.answers?.length) {
      return market.answers.map((answer) => {
        const next = echo.answers?.find((row) => row.id === answer.id);
        return next ? { ...answer, probability: next.probability } : answer;
      });
    }
    if (!echo?.answerId) return market.answers;
    return market.answers.map((answer) => (answer.id === echo.answerId ? { ...answer, probability: echo.probability } : answer));
  }, [echo, market.answers]);
  const chartPoints = useMemo(() => market.points.map((point) => {
    if (market.type !== "SCALAR" || !market.scalar) return point;
    const unit = scalarChartValue(point.p, point.snapshot.YES, market.scalar.low, market.scalar.high);
    return { ...point, p: unit, snapshot: { ...point.snapshot, YES: unit } };
  }), [market.points, market.scalar, market.type]);
  const echoUnit = echo
    ? market.type === "SCALAR" && market.scalar
      ? echo.estimate ?? scalarChartValue(echo.probability, undefined, market.scalar.low, market.scalar.high)
      : echo.probability
    : null;
  const echoedPoints = useMemo(
    () => (echo && echoUnit !== null ? [...chartPoints, { t: Date.now(), p: echoUnit, snapshot: { YES: echoUnit } }] : chartPoints),
    [chartPoints, echo, echoUnit],
  );
  const leader = [...echoedAnswers].sort((a, b) => b.probability - a.probability)[0];
  const scalar = market.type === "SCALAR" && market.scalar
    ? { ...market.scalar, estimate: echo?.estimate ?? market.scalar.estimate }
    : null;
  const headline = scalar ? scalar.estimate : echo && market.type === "BINARY" ? echo.probability : market.type !== "BINARY" && leader ? leader.probability : market.probability;
  const headlineLabel = scalar ? scalar.label : market.type !== "BINARY" && leader ? leader.text : "chance";
  const viewMarket = {
    ...market,
    answers: echoedAnswers,
    probability: market.type === "SCALAR" ? market.probability : typeof headline === "number" && market.type === "BINARY" ? headline : market.probability,
    scalar,
    poolYes: market.poolYes,
    poolNo: market.poolNo,
  };

  const framed = filterChartPoints(echoedPoints, chartFrame);
  const delta = chartDelta(framed, Boolean(scalar));

  return (
    <div className="mobile-market-page mx-auto grid max-w-[1120px] gap-6 px-4 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:grid-cols-[minmax(0,1fr)_minmax(0,332px)] lg:px-8 lg:pb-10">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12px] text-secondary">
            <Avatar name={market.creator.name} color={market.creator.avatarColor} size={20} />
            <Link href={`/profile/${market.creator.username}`} className="truncate font-medium text-ink hover:underline">
              {market.creator.name}
            </Link>
            <span className="text-muted">·</span>
            <Link href={`/?topic=${topicId}&fy=0`} className="hover:text-ink">
              {topic ? t(topicCopyKey(topic.id)) : market.topic}
            </Link>
            <span className="text-muted">·</span>
            <span>{market.type === "BINARY" ? t("binary") : market.type === "POLL" ? t("poll") : market.type === "NUMERIC" ? t("numeric") : market.type === "INDEPENDENT" ? "Independent" : market.type === "SCALAR" ? "Scalar" : t("multiple")}</span>
          </div>
          <Actions
            market={market}
            user={user}
            canResolve={canResolve}
            alertOpen={alertOpen}
            onAlertOpen={setAlertOpen}
          />
        </div>
        <div className="mt-4 flex min-w-0 items-start justify-between gap-3 sm:gap-4">
          <h1 className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-[28px] font-medium leading-[1.18] tracking-tight text-ink">{market.question}</h1>
          <div className="shrink-0 text-right">
            <div className="figure num text-[40px] font-medium leading-none tracking-tight tabular-nums" data-testid="market-probability">
              {scalar ? formatScalarValue(Number(headline)) : formatPercent(headline, headline > 0.995 || headline < 0.015 ? 0 : 1)}
            </div>
            <HeadlineCaption label={scalar ? scalar.unit || scalar.label : headlineLabel} />
            <DeltaBadge delta={delta} scalar={scalar} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-secondary">
          <span className="num">{market.traders} {market.traders === 1 ? t("trader") : t("traders")}</span>
          <span>{formatClose(market.closeAt, new Date(), { closes: t("closes"), closed: t("closed"), locale: lang })}</span>
          {market.type !== "POLL" && !market.resolution && user && (
            <button type="button" className="text-ink underline decoration-line underline-offset-2" data-testid="add-liquidity" onClick={() => setSubsidyOpen(true)}>
              {t("addLiquidity")}
            </button>
          )}
          {resolved && <span className="rounded-full bg-pill px-2.5 py-0.5 text-xs font-medium text-ink">{resolved}</span>}
        {phase === "resolved" && disputeWindowOpen(market.resolvedAt) && user && user.id !== market.creatorId && <DisputeBox slug={market.slug} />}
        </div>
        {phase === "awaiting" && (
          <p className="mt-3 rounded-xl border border-line bg-pill px-3 py-2 text-sm text-ink" data-testid="awaiting-resolution">
            Closed, awaiting resolution.
          </p>
        )}
        {market.type !== "POLL" && (
          <div className="mt-5">
            <ProbChart
              points={echoedPoints}
              answers={market.answers}
              type={market.type === "BINARY" || market.type === "SCALAR" ? "BINARY" : "MULTIPLE"}
              heading={market.type === "SCALAR" ? "Expected value" : undefined}
              frame={chartFrame}
              onFrameChange={setChartFrame}
              scale={scalar ? { kind: "scalar", low: scalar.low, high: scalar.high, unit: scalar.unit } : { kind: "prob" }}
              markers={
                user
                  ? market.trades
                      .filter((trade) => trade.user.username === user.username && trade.side !== "SUBSIDY")
                      .map((trade) => ({
                        t: new Date(trade.createdAt).getTime(),
                        p: scalar ? scalarChartValue(trade.probAfter, undefined, scalar.low, scalar.high) : trade.probAfter,
                        side: trade.side,
                        outcome: tradeOutcomeLabel(market.type, trade.outcome),
                        amount: trade.amount,
                      }))
                  : []
              }
            />
          </div>
        )}
        <KeyMetrics market={market} />
        {market.creatorBlocked && (
          <p className="mt-3 text-sm text-secondary" data-testid="creator-block-notice">
            The creator has blocked themselves from betting in this market.
          </p>
        )}
        {market.type === "MULTIPLE" && !market.resolution && (
          <OutcomeBoard market={viewMarket} selected={answerId} onSelect={setAnswerId} />
        )}
        {market.type === "INDEPENDENT" && !market.resolution && (
          <IndependentBoard market={viewMarket} selected={answerId} onSelect={setAnswerId} />
        )}
        {market.type === "SCALAR" && scalar && <ScalarRange scalar={scalar} />}
        {market.type === "NUMERIC" && <Histogram market={viewMarket} selected={answerId} onSelect={setAnswerId} />}
        {market.type === "POLL" && <PollBoard market={market} signedIn={Boolean(user)} />}
        <Description text={market.description} />
        {(market.type === "BINARY" || market.type === "SCALAR" || market.type === "INDEPENDENT") && (
          <OrderBook book={market.orderBook} scalar={market.type === "SCALAR"} answers={market.type === "INDEPENDENT" ? market.answers : undefined} answerBooks={market.answerBooks} />
        )}
        <Tabs market={market} signedIn={Boolean(user)} user={user} />
        {market.related.length > 0 && (
          <section className="mt-6" data-testid="related-markets">
            <h2 className="text-sm font-medium text-ink">Related markets</h2>
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
              {market.related.map((item) => (
                <li key={item.slug}>
                  <Link href={`/market/${item.slug}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-pill">
                    <span className="min-w-0 truncate text-ink">{item.question}</span>
                    <span className="num shrink-0 rounded-full bg-pill px-2 py-0.5 text-xs text-ink">{formatPercent(item.probability)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {market.type !== "POLL" && (
      <aside className="hidden min-w-0 lg:block">
        <div className="sticky top-6 min-w-0">
          <BetPanel
            market={viewMarket}
            balance={user?.balance ?? null}
            tradingBalance={tradingBalance}
            signedIn={Boolean(user)}
            selectedAnswerId={answerId}
            onSelectAnswer={setAnswerId}
            onOptimistic={setEcho}
            blocked={blocked}
            initialOutcome={initialOutcome}
          />
        </div>
      </aside>
      )}

      {market.type !== "POLL" && !market.resolution && (
        <div
          className="mobile-trade-bar fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas px-4 pt-3 lg:hidden"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          data-testid="mobile-trade-bar"
        >
          <div className="flex items-center gap-3">
            <div>
              <div className="num text-xl font-medium leading-none tabular-nums">{scalar ? formatScalarValue(Number(headline)) : formatPercent(headline)}</div>
              <div className="mt-1 text-[11px] uppercase tracking-wide text-muted">{scalar ? scalar.unit || "expected" : "chance"}</div>
            </div>
            <button type="button" className="btn-primary h-11 flex-1" onClick={() => setSheet(true)} data-testid="mobile-trade">
              Trade
            </button>
          </div>
        </div>
      )}
      {sheet && (
        <div className="fixed inset-0 z-[80] lg:hidden">
          <button type="button" aria-label="Close trade panel" className="absolute inset-0 scrim" onClick={() => setSheet(false)} />
          <div className="absolute inset-x-0 bottom-0 flex max-h-[min(92dvh,calc(100dvh-0.5rem))] flex-col overflow-hidden rounded-t-2xl bg-canvas shadow-sheet pb-[env(safe-area-inset-bottom)]" data-testid="trade-sheet">
            <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-3">
              <h2 className="text-sm font-medium">Trade</h2>
              <button type="button" className="text-sm text-secondary" onClick={() => setSheet(false)}>
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-4 pb-3">
            <BetPanel
              market={viewMarket}
              balance={user?.balance ?? null}
              tradingBalance={tradingBalance}
              signedIn={Boolean(user)}
              selectedAnswerId={answerId}
              onSelectAnswer={setAnswerId}
              onOptimistic={setEcho}
              blocked={blocked}
              initialOutcome={initialOutcome}
              compact
            />
            </div>
          </div>
        </div>
      )}
      {subsidyOpen && <SubsidyModal slug={market.slug} balance={user?.balance ?? 0} onClose={() => setSubsidyOpen(false)} />}
    </div>
  );
}

function DisputeBox({ slug }: { slug: string }) {
  const router = useRouter();
  const toast = useToast();
  const [body, setBody] = useState("");
  return (
    <form
      className="mt-3"
      data-testid="dispute-form"
      onSubmit={(event) => {
        event.preventDefault();
        void postJson(`/api/markets/${slug}/dispute`, { body })
          .then(() => {
            toast("Dispute posted");
            setBody("");
            router.refresh();
          })
          .catch((error: unknown) => toast(error instanceof Error ? error.message : "Could not post the dispute"));
      }}
    >
      <label className="block text-sm text-secondary">
        Dispute this resolution
        <textarea value={body} onChange={(event) => setBody(event.target.value)} className="field mt-1 min-h-20" placeholder="What should the creator reconsider?" data-testid="dispute-body" />
      </label>
      <button type="submit" className="btn mt-2 h-9 border border-line bg-card px-3 text-sm text-ink hover:bg-pill">
        Post dispute
      </button>
    </form>
  );
}

function HeadlineCaption({ label }: { label: string }) {
  const { t } = useI18n();
  return <div className="mt-1.5 max-w-[140px] truncate text-[11px] font-medium uppercase tracking-[0.08em] text-muted">{label === "chance" ? t("chance") : label}</div>;
}

function chartDelta(points: { p: number; snapshot: Record<string, number> }[], scalar: boolean) {
  if (points.length < 2) return 0;
  const first = points[0].snapshot.YES ?? points[0].p;
  const last = points[points.length - 1].snapshot.YES ?? points[points.length - 1].p;
  return scalar ? last - first : (last - first) * 100;
}

function DeltaBadge({ delta, scalar }: { delta: number; scalar: MarketDetail["scalar"] }) {
  const flat = Math.abs(delta) < (scalar ? 0.005 : 0.05);
  const up = delta > 0;
  const tone = flat ? "text-muted" : up ? "text-yes" : "text-no";
  const arrow = flat ? "–" : up ? "▲" : "▼";
  const amount = scalar
    ? `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${formatScalarValue(Math.abs(delta))}${scalar.unit ? ` ${scalar.unit}` : ""}`
    : `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta).toFixed(1)} pts`;
  return (
    <div className={cn("num mt-1.5 text-[12px] tabular-nums", tone)} data-testid="market-delta">
      {arrow} {amount}
    </div>
  );
}

function relativeTime(iso: string) {
  const delta = Date.now() - new Date(iso).getTime();
  const minutes = Math.max(0, Math.round(delta / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function KeyMetrics({ market }: { market: MarketDetail }) {
  const { t } = useI18n();
  const brief = marketBrief({
    trades: market.trades.map((trade) => ({
      amount: trade.amount,
      outcome: trade.outcome,
      side: trade.side,
      createdAt: trade.createdAt,
      probBefore: trade.probBefore,
      probAfter: trade.probAfter,
    })),
    comments: market.comments.map((comment) => ({ createdAt: comment.createdAt })),
    marketType: market.type,
  });
  const hours = Math.max(0, (new Date(market.closeAt).getTime() - Date.now()) / 3_600_000);
  const bestYes = market.orderBook.yes[0]?.limitProb ?? market.probability;
  const bestNo = market.orderBook.no[0]?.limitProb ?? 1 - market.probability;
  const spread = Math.abs(1 - bestNo - bestYes);
  const confidence = resolutionConfidence({ hoursToClose: hours, liquidity: market.liquidity, volume: market.volume, spread });
  const label = confidence.label === "Deep" ? t("deep") : confidence.label === "Fair" ? t("fair") : t("thin");
  const largest = [...market.trades].filter((trade) => trade.side !== "SUBSIDY").sort((a, b) => b.amount - a.amount)[0];
  const cells = [
    { label: "Volume", value: `${formatTp(market.volume)} TP`, test: "metric-volume" },
    { label: "Liquidity", value: `${formatTp(market.liquidity)} TP`, test: "market-liquidity" },
    { label: "Depth & Spread", value: `${label} · ${(spread * 100).toFixed(1)} pts`, test: "confidence" },
    {
      label: "Largest Fill",
      value: largest ? `${formatTp(largest.amount)} TP ${largest.side.toLowerCase()} ${tradeOutcomeLabel(market.type, largest.outcome)}` : brief.largest ? `${formatTp(brief.largest.amount)} TP` : "—",
      hint: largest ? relativeTime(largest.createdAt) : "No fills yet",
      test: "market-brief",
    },
  ];
  return (
    <section className="mt-5 grid grid-cols-2 gap-y-4 border-y border-line py-4 md:grid-cols-4" data-testid="key-metrics">
      {cells.map((cell, index) => (
        <div key={cell.label} className={cn("min-w-0 px-3", index > 0 && "md:border-l md:border-line")} data-testid={cell.test}>
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{cell.label}</div>
          <div className="num mt-1 text-sm font-medium tabular-nums text-ink">{cell.value}</div>
          {"hint" in cell && cell.hint ? <div className="mt-0.5 text-[11px] text-muted">{cell.hint}</div> : null}
        </div>
      ))}
    </section>
  );
}

function AlertForm({
  slug,
  signedIn,
  scalar,
  onSaved,
}: {
  slug: string;
  signedIn: boolean;
  scalar: MarketDetail["scalar"];
  onSaved: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const { t } = useI18n();
  const [threshold, setThreshold] = useState(scalar ? formatScalarValue((scalar.low + scalar.high) / 2) : "60");
  const [direction, setDirection] = useState<"above" | "below">("above");
  async function save() {
    if (!signedIn) {
      router.push(`/signin?next=/market/${slug}`);
      return;
    }
    try {
      const raw = Number(threshold);
      const long = scalar ? scalarLongProb(raw, scalar.low, scalar.high) : raw / 100;
      await postJson(`/api/markets/${slug}/alert`, { threshold: long, direction });
      toast(t("alertSaved"));
      onSaved();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not set the alert");
    }
  }
  return (
    <form
      className="w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-card p-3 shadow-sheet"
      data-testid="alert-popover"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Price alert</div>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-pill p-0.5">
        {(["above", "below"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setDirection(item)}
            className={cn("rounded-md px-2 py-1.5 text-xs font-medium", direction === item ? "bg-card text-ink shadow-card" : "text-secondary")}
          >
            {item === "above" ? t("above") : t("below")}
          </button>
        ))}
      </div>
      <label className="mt-2 block text-xs text-secondary">
        Threshold{scalar?.unit ? ` (${scalar.unit})` : " (%)"}
        <input
          value={threshold}
          onChange={(event) => setThreshold(event.target.value)}
          inputMode="decimal"
          className="field num mt-1 h-9"
          aria-label={scalar ? `Threshold ${scalar.unit || "value"}` : "Threshold percent"}
          data-testid="alert-threshold"
        />
      </label>
      <button type="submit" className="btn-primary mt-3 h-9 w-full text-sm" data-testid="alert-save">
        {t("alert")}
      </button>
    </form>
  );
}

function Description({ text }: { text: string }) {
  const { t } = useI18n();
  const blocks = parseMarkdown(text);
  const long = text.length > 280;
  const [open, setOpen] = useState(false);
  const shown = long && !open ? blocks.slice(0, 2) : blocks;
  return (
    <section className="mt-6 border-t border-line pt-5" data-testid="resolution-criteria">
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Resolution criteria</h2>
      <div className="mt-3 text-[15px] leading-7 text-ink">
        {shown.length ? <RichText blocks={shown} /> : <p className="whitespace-pre-wrap leading-7 text-secondary">{text}</p>}
      </div>
      {long && (
        <button type="button" className="mt-3 text-sm text-ink underline decoration-line underline-offset-2" data-testid="description-toggle" onClick={() => setOpen((value) => !value)}>
          {open ? t("showLess") : t("showMore")}
        </button>
      )}
    </section>
  );
}

function SubsidyModal({ slug, balance, onClose }: { slug: string; balance: number; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { t } = useI18n();
  const [amount, setAmount] = useState("50");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setPending(true);
    setError(null);
    try {
      await postJson(`/api/markets/${slug}/liquidity`, { amount: Number(amount) });
      toast("Liquidity added");
      onClose();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add liquidity");
      setPending(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-4 sm:items-center">
      <button type="button" aria-label="Close add liquidity" className="absolute inset-0 scrim" onClick={onClose} />
      <div className="surface relative z-10 w-full max-w-sm p-4" data-testid="liquidity-modal">
        <h2 className="text-sm font-medium text-ink">{t("addLiquidity")}</h2>
        <p className="mt-1 text-sm text-secondary">This deepens the pool and leaves the probability where it is. You have {formatTp(balance)} TP.</p>
        <input data-testid="liquidity-amount" value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" className="field num mt-3" />
        {error && <p className="mt-2 text-sm text-no">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" data-testid="liquidity-submit" disabled={pending} onClick={() => void submit()}>
            {pending ? t("adding") : t("addLiquidity")}
          </button>
        </div>
      </div>
    </div>
  );
}

function OrderBook({
  book,
  scalar,
  answers,
  answerBooks,
}: {
  book: MarketDetail["orderBook"];
  scalar?: boolean;
  answers?: MarketDetail["answers"];
  answerBooks?: MarketDetail["answerBooks"];
}) {
  const { t } = useI18n();
  const books = answerBooks && answerBooks.length > 0
    ? answerBooks.map((row) => ({
        key: row.answerId,
        label: answers?.find((answer) => answer.id === row.answerId)?.text ?? row.answerId,
        yes: row.yes,
        no: row.no,
      }))
    : [{ key: "market", label: "", yes: book.yes, no: book.no }];
  return (
    <section className="surface mt-4 p-4" data-testid="order-book">
      <h2 className="text-sm font-medium text-ink">{t("orderBook")}</h2>
      <p className="mt-0.5 text-xs text-muted">{t("orderBookBody")}</p>
      {books.map((row) => (
        <div key={row.key} className="mt-3" data-testid={row.key === "market" ? undefined : `order-book-${row.key}`}>
          {row.label ? <h3 className="text-sm text-ink">{row.label}</h3> : null}
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <BookSide title={scalar ? "Higher bids" : t("yesBids")} rows={row.yes} tone="yes" empty={t("noOrders")} />
            <BookSide title={scalar ? "Lower bids" : t("noBids")} rows={row.no} tone="no" empty={t("noOrders")} />
          </div>
        </div>
      ))}
    </section>
  );
}

function BookSide({
  title,
  rows,
  tone,
  empty,
}: {
  title: string;
  rows: MarketDetail["orderBook"]["yes"];
  tone: "yes" | "no";
  empty: string;
}) {
  return (
    <div>
      <h3 className={cn("text-xs font-medium uppercase tracking-wide", tone === "yes" ? "text-yes" : "text-no")}>{title}</h3>
      <ul className="mt-2 divide-y divide-line">
        {rows.length === 0 && <li className="py-2 text-sm text-muted">{empty}</li>}
        {rows.map((row) => (
          <li key={`${tone}-${row.limitProb}`} className="flex items-center justify-between py-1.5 text-sm">
            <span className="num">{formatPercent(row.limitProb, 1)}</span>
            <span className="num text-secondary">{formatTp(row.amount)} TP</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PollBoard({ market, signedIn }: { market: MarketDetail; signedIn: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);
  const total = market.answers.reduce((sum, answer) => sum + answer.votes, 0);
  async function vote(answerId: string) {
    if (!signedIn) {
      router.push(`/signin?next=/market/${market.slug}`);
      return;
    }
    setPending(answerId);
    try {
      await postJson(`/api/markets/${market.slug}/vote`, { answerId });
      toast(market.myVote ? "Vote updated" : "Vote counted");
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Vote failed");
    } finally {
      setPending(null);
    }
  }
  return (
    <section className="surface mt-4 divide-y divide-line" data-testid="poll-board">
      <div className="px-4 py-3 text-sm text-secondary">{total} {total === 1 ? "vote" : "votes"}. You can change yours until the poll closes.</div>
      {market.answers.map((answer) => (
        <div key={answer.id} className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium">{answer.text}</span>
              <span className="num text-secondary">
                {formatPercent(answer.probability, 1)} · {answer.votes}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-[4px] bg-pill">
              <div className="h-full rounded-none bg-action" style={{ width: `${Math.max(answer.votes ? 2 : 0, answer.probability * 100)}%` }} />
            </div>
          </div>
          <button
            type="button"
            data-testid={`vote-${answer.id}`}
            disabled={pending === answer.id}
            onClick={() => void vote(answer.id)}
            className={cn("btn h-8 shrink-0 px-3 text-xs", market.myVote === answer.id ? "btn-primary" : "border border-line bg-card text-ink")}
          >
            {market.myVote === answer.id ? "Your vote" : "Vote"}
          </button>
        </div>
      ))}
    </section>
  );
}

function Histogram({
  market,
  selected,
  onSelect,
}: {
  market: MarketDetail;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <section className="surface mt-4 p-4" data-testid="histogram">
      <h2 className="text-sm font-medium text-ink">{t("distribution")}</h2>
      <p className="mt-0.5 text-xs text-muted">{t("bucketCaption")}</p>
      <ul className="mt-3 space-y-2">
        {market.answers.map((answer) => (
          <li key={answer.id}>
            <button
              type="button"
              data-testid={`bucket-${answer.id}`}
              onClick={() => onSelect(answer.id)}
              className={cn("grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm", selected === answer.id && "bg-pill")}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{answer.text}</span>
                <span className="mt-1 block h-2 overflow-hidden rounded-[4px] bg-warm">
                  <span className="block h-full rounded-none bg-action" style={{ width: `${Math.max(answer.probability ? 2 : 0, answer.probability * 100)}%` }} />
                </span>
              </span>
              <span className="num">{formatPercent(answer.probability, 1)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ScalarRange({ scalar }: { scalar: NonNullable<MarketDetail["scalar"]> }) {
  const span = Math.max(1e-9, scalar.high - scalar.low);
  const ratio = Math.min(1, Math.max(0, (scalar.estimate - scalar.low) / span));
  const ticks = scalarTicks(scalar.low, scalar.high);
  const unit = scalar.unit ? ` ${scalar.unit}` : "";
  return (
    <section className="mt-6" data-testid="scalar-range">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Settlement ruler</h2>
        <div className="num text-sm tabular-nums text-ink">{formatScalarMeasure(scalar.estimate, scalar.unit)}</div>
      </div>
      <div className="relative mt-4 h-12">
        <div className="absolute left-0 right-0 top-6 h-px bg-line" />
        {ticks.map((tick, index) => {
          const left = ((tick - scalar.low) / span) * 100;
          const edge = index === 0 ? "items-start" : index === ticks.length - 1 ? "items-end -translate-x-full" : "items-center -translate-x-1/2";
          return (
            <div key={tick} className={cn("absolute top-4 flex flex-col", edge)} style={{ left: `${left}%` }}>
              <span className="h-4 w-px bg-line" />
              <span className="num mt-1 whitespace-nowrap text-[10px] tabular-nums text-muted">{formatScalarMeasure(tick, scalar.unit)}</span>
            </div>
          );
        })}
        <div className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${ratio * 100}%` }} data-testid="scalar-marker">
          <span className="num text-[11px] font-medium tabular-nums" style={{ color: "var(--figure)" }}>
            {formatScalarMeasure(scalar.estimate, scalar.unit)}
          </span>
          <span className="mt-0.5 h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent" style={{ borderTopColor: "var(--figure)" }} />
        </div>
      </div>
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <div className="border-t border-line pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Higher</div>
          <p className="mt-1 text-sm text-ink">Higher pays 1.00 TP at {formatScalarMeasure(scalar.high, scalar.unit)}</p>
          <p className="mt-0.5 text-xs text-muted">Linear in between.</p>
        </div>
        <div className="border-t border-line pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Lower</div>
          <p className="mt-1 text-sm text-ink">Lower pays 1.00 TP at {formatScalarMeasure(scalar.low, scalar.unit)}</p>
          <p className="mt-0.5 text-xs text-muted">Linear in between.</p>
        </div>
      </div>
    </section>
  );
}

function IndependentBoard({
  market,
  selected,
  onSelect,
}: {
  market: MarketDetail;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const ranked = [...market.answers].sort((a, b) => b.probability - a.probability);
  return (
    <section className="surface mt-4 divide-y divide-line overflow-hidden" data-testid="independent-board">
      <p className="px-4 py-3 text-sm text-secondary">Each answer is its own YES/NO market. More than one can resolve YES.</p>
      {ranked.map((answer) => (
        <div key={answer.id} className={cn("flex items-center gap-3 px-4 py-3 hover:bg-pill", selected === answer.id && "bg-pill")}>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate font-medium">{answer.text}</span>
              <span className="num shrink-0">{formatPercent(answer.probability, 1)}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-[4px] bg-pill">
              <div className="h-full rounded-none bg-action" style={{ width: `${Math.max(1.5, answer.probability * 100)}%` }} />
            </div>
          </div>
          <button
            type="button"
            data-testid={`answer-${answer.id}`}
            onClick={() => onSelect(answer.id)}
            className={cn("btn-yes h-8 shrink-0 px-3 text-xs", selected === answer.id && "ring-1 ring-yes")}
          >
            Trade
          </button>
        </div>
      ))}
    </section>
  );
}

function OutcomeBoard({
  market,
  selected,
  onSelect,
}: {
  market: MarketDetail;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const ranked = [...market.answers].sort((a, b) => b.probability - a.probability);
  return (
    <section className="surface mt-4 divide-y divide-line overflow-hidden" data-testid="outcome-board">
      {ranked.map((answer) => (
        <div
          key={answer.id}
          data-testid={`outcome-row-${answer.id}`}
          className={cn("flex items-center gap-3 px-4 py-3 hover:bg-pill", selected === answer.id && "bg-pill")}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate font-medium">{answer.text}</span>
              <span className="num shrink-0">{formatPercent(answer.probability, 1)}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-[4px] bg-pill">
              <div className="h-full rounded-none bg-action" style={{ width: `${Math.max(1.5, answer.probability * 100)}%` }} />
            </div>
          </div>
          <button
            type="button"
            data-testid={`answer-${answer.id}`}
            onClick={() => onSelect(answer.id)}
            className={cn("btn-yes h-8 shrink-0 px-3 text-xs", selected === answer.id && "ring-1 ring-yes")}
          >
            {t("yesWord")}
          </button>
        </div>
      ))}
    </section>
  );
}

function Actions({
  market,
  user,
  canResolve,
  alertOpen,
  onAlertOpen,
}: {
  market: MarketDetail;
  user: Session | null;
  canResolve: boolean;
  alertOpen: boolean;
  onAlertOpen: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState<"note" | "close" | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [saved, setSaved] = useState(market.bookmarked);
  const [alertSet, setAlertSet] = useState(market.hasAlert);
  const [reportOpen, setReportOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reason, setReason] = useState("criteria");
  const [reportNote, setReportNote] = useState("");
  const moreRef = useRef<HTMLDivElement>(null);
  const shareMenuRef = useViewportClamp<HTMLDivElement>(shareOpen);
  const alertMenuRef = useViewportClamp<HTMLDivElement>(alertOpen);
  const moreMenuRef = useViewportClamp<HTMLDivElement>(moreOpen);
  const reportFormRef = useViewportClamp<HTMLFormElement>(reportOpen);
  const tool = "inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-muted hover:bg-pill hover:text-ink";

  useEffect(() => {
    setAlertSet(market.hasAlert);
  }, [market.hasAlert, market.slug]);

  useEffect(() => {
    if (!moreOpen) return;
    function onPointer(event: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(event.target as Node)) setMoreOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMoreOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  async function bookmark() {
    if (!user) {
      router.push(`/signin?next=/market/${market.slug}`);
      return;
    }
    const result = await postJson<{ saved: boolean }>(`/api/markets/${market.slug}/bookmark`);
    setSaved(result.saved);
    toast(result.saved ? t("savedToPortfolio") : t("removedSaved"));
  }

  async function copy(text: string, message: string) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "true");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      copied = document.execCommand("copy");
      area.remove();
    }
    toast(copied ? message : "Could not copy from this browser");
    if (copied) setShareOpen(false);
  }

  return (
    <div className="relative shrink-0">
      {reportOpen && (
        <form
          ref={reportFormRef}
          className="absolute right-0 top-10 z-30 flex w-[min(100vw-1.5rem,28rem)] max-w-[calc(100vw-1.5rem)] flex-wrap items-end gap-2 rounded-xl border border-line bg-card p-3 shadow-sheet"
          data-testid="report-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user) {
              router.push(`/signin?next=/market/${market.slug}`);
              return;
            }
            void postJson(`/api/markets/${market.slug}/report`, { reason, note: reportNote })
              .then(() => {
                toast("Flagged for the queue");
                setReportOpen(false);
                setReportNote("");
              })
              .catch((error: unknown) => toast(error instanceof Error ? error.message : "Could not flag this market"));
          }}
        >
          <label className="text-sm text-secondary">
            {t("reason")}
            <select value={reason} onChange={(event) => setReason(event.target.value)} className="field mt-1 h-9" aria-label={t("reason")}>
              <option value="criteria">{t("unclear")}</option>
              <option value="duplicate">{t("duplicateMarket")}</option>
              <option value="abuse">{t("abuse")}</option>
              <option value="other">{t("otherReason")}</option>
            </select>
          </label>
          <label className="min-w-[180px] flex-1 text-sm text-secondary">
            {t("noteLabel")}
            <input value={reportNote} onChange={(event) => setReportNote(event.target.value)} className="field mt-1 h-9" aria-label="Report note" />
          </label>
          <button type="submit" className="btn h-9 border border-line bg-card px-3 text-sm text-ink hover:bg-pill" data-testid="report-submit">
            {t("flag")}
          </button>
        </form>
      )}
      <div className="relative flex items-center gap-0.5" data-testid="market-toolbar">
        <button type="button" onClick={() => void bookmark()} className={cn(tool, saved && "bg-pill text-ink")} aria-label={saved ? t("saved") : t("saveName")} title={saved ? t("saved") : t("saveName")}>
          <BookmarkIcon filled={saved} />
        </button>
        {market.type !== "POLL" && (
          <div className="relative">
            <button
              type="button"
              data-testid="alert-open"
              onClick={() => {
                setMoreOpen(false);
                setShareOpen(false);
                onAlertOpen(!alertOpen);
              }}
              className={cn(tool, (alertOpen || alertSet) && "bg-pill text-ink")}
              aria-label="Price alert"
              title="Price alert"
            >
              <AlertBellIcon />
            </button>
            {alertOpen && (
              <div ref={alertMenuRef} className="absolute right-0 z-30 mt-2 max-w-[calc(100vw-1.5rem)]">
                <AlertForm
                  slug={market.slug}
                  signedIn={Boolean(user)}
                  scalar={market.type === "SCALAR" ? market.scalar : null}
                  onSaved={() => {
                    setAlertSet(true);
                    onAlertOpen(false);
                  }}
                />
              </div>
            )}
          </div>
        )}
        <div className="relative">
          <button
            type="button"
            data-testid="share-open"
            onClick={() => {
              setMoreOpen(false);
              onAlertOpen(false);
              setShareOpen((value) => !value);
            }}
            className={cn(tool, shareOpen && "bg-pill text-ink")}
            aria-label={t("share")}
            title={t("share")}
          >
            <ShareIcon />
          </button>
          {shareOpen && (
            <div ref={shareMenuRef} className="absolute right-0 z-20 mt-1 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-card p-1 shadow-sheet" data-testid="share-menu">
              <div className="px-3 py-2" data-testid="share-preview">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{market.topic}</p>
                <p className="mt-1 text-sm font-medium leading-snug text-ink">{market.question}</p>
                <p className="num mt-1 text-sm text-ink">{market.type === "SCALAR" && market.scalar ? `${formatScalarValue(market.scalar.estimate)} ${market.scalar.unit}` : formatPercent(market.probability)}</p>
              </div>
              <button type="button" className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-pill" data-testid="share-link" onClick={() => void copy(window.location.href, t("linkCopied"))}>
                {t("copyLink")}
              </button>
              <button
                type="button"
                className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-pill"
                data-testid="share-embed"
                onClick={() => void copy(embedSnippet(window.location.origin, market.slug), "Embed code copied")}
              >
                {t("copyEmbed")}
              </button>
            </div>
          )}
        </div>
        <div className="relative" ref={moreRef}>
          <button
            type="button"
            data-testid="market-more"
            onClick={() => {
              setShareOpen(false);
              onAlertOpen(false);
              setMoreOpen((value) => !value);
            }}
            className={cn(tool, moreOpen && "bg-pill text-ink")}
            aria-label={t("more")}
            title={t("more")}
            aria-expanded={moreOpen}
          >
            <MoreDotsIcon />
          </button>
          {moreOpen && (
            <div ref={moreMenuRef} className="absolute right-0 z-30 mt-1 w-40 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-card p-1 shadow-sheet" data-testid="market-more-menu">
              <button
                type="button"
                data-testid="report-open"
                onClick={() => {
                  setMoreOpen(false);
                  setReportOpen((value) => !value);
                }}
                className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-pill"
              >
                {t("report")}
              </button>
              {canResolve && (
                <>
                  <button
                    type="button"
                    data-testid="edit-market"
                    onClick={() => {
                      setMoreOpen(false);
                      setManage("note");
                    }}
                    className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-pill"
                  >
                    Update
                  </button>
                  <button
                    type="button"
                    data-testid="extend-close"
                    onClick={() => {
                      setMoreOpen(false);
                      setManage("close");
                    }}
                    className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-pill"
                  >
                    Close time
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {canResolve && (
          <button
            type="button"
            data-testid="resolve-open"
            onClick={() => setOpen(true)}
            className="ml-1 h-7 rounded-[6px] px-2 text-xs text-secondary hover:bg-pill hover:text-ink"
          >
            Resolve
          </button>
        )}
      </div>
      {open && <ResolveModal market={market} onClose={() => setOpen(false)} />}
      {manage && <ManageModal market={market} mode={manage} onClose={() => setManage(null)} />}
    </div>
  );
}

function ResolveModal({ market, onClose }: { market: MarketDetail; onClose: () => void }) {
  const router = useRouter();
  const [choice, setChoice] = useState(market.type === "BINARY" || market.type === "SCALAR" ? "YES" : market.answers[0]?.id ?? "CANCEL");
  const [scalarValue, setScalarValue] = useState(String(market.scalar?.estimate ?? ""));
  const [indep, setIndep] = useState<Record<string, "YES" | "NO">>(
    Object.fromEntries(market.answers.map((answer) => [answer.id, "NO"])),
  );
  const [percent, setPercent] = useState(50);
  const [weights, setWeights] = useState<Record<string, string>>(Object.fromEntries(market.answers.map((answer) => [answer.id, ""])));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      let body: Record<string, unknown> = { note };
      if (market.type === "BINARY") {
        if (choice === "MKT") body = { resolution: "MKT", probability: percent / 100, note };
        else body = { resolution: choice, note };
      } else if (market.type === "SCALAR") {
        body = choice === "CANCEL" ? { resolution: "CANCEL", note } : { resolution: "SCALAR", value: Number(scalarValue), note };
      } else if (market.type === "INDEPENDENT") {
        body = choice === "CANCEL" ? { resolution: "CANCEL", note } : { resolution: "INDEPENDENT", outcomes: indep, note };
      } else if (choice === "CANCEL") {
        body = { resolution: "CANCEL", note };
      } else if (choice === "MKT") {
        body = { resolution: "MKT_MULTI", weights: Object.fromEntries(market.answers.map((answer) => [answer.id, Number(weights[answer.id] || 0)])), note };
      } else {
        body = { resolution: "ANSWER", answerId: choice, note };
      }
      await postJson(`/api/markets/${market.slug}/resolve`, body);
      onClose();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not resolve");
    } finally {
      setPending(false);
    }
  }

  const binaryChoices = [
    { id: "YES", label: "YES" },
    { id: "NO", label: "NO" },
    { id: "MKT", label: "Partial (probability)" },
    { id: "CANCEL", label: "N/A / cancel" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center scrim p-4 sm:items-center">
      <div className="surface w-full max-w-md p-5" role="dialog" aria-labelledby="resolve-title">
        <h2 id="resolve-title" className="text-lg font-medium">Resolve market</h2>
        <p className="mt-1 text-sm text-secondary">This settles every position and cannot be undone.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {(market.type === "BINARY" ? binaryChoices : []).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`resolve-${item.id.toLowerCase()}`}
              onClick={() => setChoice(item.id)}
              className={cn("rounded-lg border px-3 py-2 text-sm", choice === item.id ? "border-action bg-pill text-ink" : "border-line text-secondary")}
            >
              {item.label}
            </button>
          ))}
          {market.type === "SCALAR" && (
            <>
              <button type="button" onClick={() => setChoice("SCALAR")} className={cn("rounded-lg border px-3 py-2 text-sm", choice !== "CANCEL" ? "border-action bg-pill text-ink" : "border-line text-secondary")}>
                Final value
              </button>
              <button type="button" data-testid="resolve-cancel" onClick={() => setChoice("CANCEL")} className={cn("rounded-lg border px-3 py-2 text-sm", choice === "CANCEL" ? "border-action bg-pill" : "border-line text-secondary")}>
                N/A cancel
              </button>
            </>
          )}
          {market.type === "INDEPENDENT" && (
            <>
              <button type="button" onClick={() => setChoice("INDEPENDENT")} className={cn("rounded-lg border px-3 py-2 text-sm", choice !== "CANCEL" ? "border-action bg-pill text-ink" : "border-line text-secondary")}>
                Mark each answer
              </button>
              <button type="button" data-testid="resolve-cancel" onClick={() => setChoice("CANCEL")} className={cn("rounded-lg border px-3 py-2 text-sm", choice === "CANCEL" ? "border-action bg-pill" : "border-line text-secondary")}>
                N/A cancel
              </button>
            </>
          )}
          {(market.type === "MULTIPLE" || market.type === "NUMERIC") &&
            market.answers.map((answer) => (
              <button
                key={answer.id}
                type="button"
                onClick={() => setChoice(answer.id)}
                className={cn("rounded-lg border px-3 py-2 text-left text-sm", choice === answer.id ? "border-action bg-pill text-ink" : "border-line text-secondary")}
              >
                {answer.text}
              </button>
            ))}
          {(market.type === "MULTIPLE" || market.type === "NUMERIC") && (
            <>
              <button type="button" onClick={() => setChoice("MKT")} className={cn("rounded-lg border px-3 py-2 text-sm", choice === "MKT" ? "border-action bg-pill" : "border-line text-secondary")}>
                Split
              </button>
              <button type="button" data-testid="resolve-cancel" onClick={() => setChoice("CANCEL")} className={cn("rounded-lg border px-3 py-2 text-sm", choice === "CANCEL" ? "border-action bg-pill" : "border-line text-secondary")}>
                N/A cancel
              </button>
            </>
          )}
        </div>
        {market.type === "SCALAR" && choice !== "CANCEL" && (
          <label className="mt-4 block text-sm text-secondary">
            Final value
            <input value={scalarValue} onChange={(event) => setScalarValue(event.target.value)} inputMode="decimal" className="field num mt-1" data-testid="resolve-scalar" />
          </label>
        )}
        {market.type === "INDEPENDENT" && choice !== "CANCEL" && (
          <div className="mt-4 space-y-2">
            {market.answers.map((answer) => (
              <div key={answer.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-secondary">{answer.text}</span>
                <div className="flex gap-1">
                  {(["YES", "NO"] as const).map((side) => (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setIndep((current) => ({ ...current, [answer.id]: side }))}
                      className={cn("rounded-md border px-2 py-1 text-xs", indep[answer.id] === side ? "border-action bg-pill text-ink" : "border-line text-secondary")}
                    >
                      {side}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {market.type === "BINARY" && choice === "MKT" && (
          <label className="mt-4 block text-sm text-secondary">
            YES pays {percent}%
            <input type="range" min={0} max={100} value={percent} onChange={(event) => setPercent(Number(event.target.value))} className="mt-2 w-full" />
          </label>
        )}
        {(market.type === "MULTIPLE" || market.type === "NUMERIC") && choice === "MKT" && (
          <div className="mt-4 space-y-2">
            {market.answers.map((answer) => (
              <label key={answer.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-secondary">{answer.text}</span>
                <input
                  value={weights[answer.id]}
                  onChange={(event) => setWeights((current) => ({ ...current, [answer.id]: event.target.value }))}
                  inputMode="decimal"
                  className="field num w-24"
                  placeholder="0"
                />
              </label>
            ))}
          </div>
        )}
        <label className="mt-4 block text-sm text-secondary">
          Note
          <textarea value={note} onChange={(event) => setNote(event.target.value)} className="field mt-1 min-h-20" placeholder="Optional resolution note" />
        </label>
        {error && <p className="mt-3 text-sm text-no">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-ghost">
            Back
          </button>
          <button type="button" data-testid="resolve-confirm" disabled={pending} onClick={() => void confirm()} className="btn-primary">
            {pending ? "Resolving" : "Resolve"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Tabs({ market, signedIn, user }: { market: MarketDetail; signedIn: boolean; user: Session | null }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"comments" | "activity" | "holders" | "about">("comments");
  const tabs = [
    ["comments", t("commentsTab")],
    ["activity", t("activityTab")],
    ["holders", t("holdersTab")],
    ["about", t("aboutTab")],
  ] as const;
  return (
    <section className="mt-5">
      <div className="flex gap-4 border-b border-line">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn("border-b-2 pb-2 text-sm", tab === id ? "border-action text-ink" : "border-transparent text-secondary")}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="pt-4">
        {tab === "comments" && <Comments market={market} signedIn={signedIn} user={user} />}
        {tab === "activity" && <Activity market={market} />}
        {tab === "holders" && <Holders market={market} />}
        {tab === "about" && <About market={market} />}
      </div>
    </section>
  );
}

function Comments({ market, signedIn, user }: { market: MarketDetail; signedIn: boolean; user: Session | null }) {
  return <CommentThread market={market} signedIn={signedIn} user={user} />;
}

function Activity({ market }: { market: MarketDetail }) {
  const [who, setWho] = useState("");
  const [side, setSide] = useState("all");
  if (market.trades.length === 0) return <p className="text-sm text-secondary">No trades yet.</p>;
  const needle = who.trim().toLowerCase();
  const rows = market.trades.filter((trade) => {
    if (side !== "all" && trade.side !== side) return false;
    if (!needle) return true;
    return trade.user.username.toLowerCase().includes(needle) || trade.user.name.toLowerCase().includes(needle);
  });
  return (
    <div data-testid="activity-panel">
      <div className="flex flex-wrap gap-2">
        <input value={who} onChange={(event) => setWho(event.target.value)} placeholder="Filter by trader" className="field h-9 max-w-xs text-sm" aria-label="Filter trades by trader" data-testid="activity-user" />
        <select value={side} onChange={(event) => setSide(event.target.value)} className="h-9 rounded-lg border border-line bg-card px-2 text-sm" aria-label="Filter trades by side" data-testid="activity-side">
          <option value="all">All sides</option>
          <option value="BUY">Buys</option>
          <option value="SELL">Sells</option>
          <option value="SUBSIDY">Liquidity</option>
        </select>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-secondary">No trades match those filters.</p>
      ) : (
    <ul className="mt-2 divide-y divide-line">
      {rows.map((trade) => (
        <li key={trade.id} className="flex items-start justify-between gap-3 py-3 text-sm">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Avatar name={trade.user.name} color={trade.user.avatarColor} size={22} />
              <Link href={`/profile/${trade.user.username}`} className="font-medium hover:underline">
                {trade.user.name}
              </Link>
              {trade.user.isBot && <span className="rounded-full bg-pill px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-secondary">BOT</span>}
              <span className="text-secondary">
                {trade.side === "SUBSIDY" ? "added liquidity" : `${trade.side === "BUY" ? "bought" : "sold"} ${tradeOutcomeLabel(market.type, trade.outcome)}`}
              </span>
            </div>
            <div className="mt-1 pl-7 text-xs text-muted">{formatDateTime(trade.createdAt)}</div>
          </div>
          <div className="num text-right">
            <div>{formatTp(trade.amount)} TP</div>
            <div className="text-xs text-secondary">
              {formatPercent(trade.probBefore, 1)} → {formatPercent(trade.probAfter, 1)}
            </div>
            {trade.side !== "SUBSIDY" && <div className="text-xs text-muted">{formatShares(trade.shares)} shares</div>}
          </div>
        </li>
      ))}
    </ul>
      )}
    </div>
  );
}

function Holders({ market }: { market: MarketDetail }) {
  if (market.holders.length === 0) return <p className="text-sm text-secondary">No open positions.</p>;
  if (market.type === "BINARY" || market.type === "SCALAR") {
    const yesSide = market.type === "SCALAR" ? "Higher" : "YES";
    const noSide = market.type === "SCALAR" ? "Lower" : "NO";
    const yes = market.holders.filter((holder) => holder.side === yesSide);
    const no = market.holders.filter((holder) => holder.side === noSide);
    return (
      <div data-testid="holders-panel">
        <p className="mb-3 text-sm text-secondary">Top holders, largest open position first.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <HolderColumn title={yesSide} rows={yes} tone="yes" />
          <HolderColumn title={noSide} rows={no} tone="no" />
        </div>
      </div>
    );
  }
  const groups = new Map<string, typeof market.holders>();
  for (const holder of market.holders) {
    const list = groups.get(holder.side) ?? [];
    list.push(holder);
    groups.set(holder.side, list);
  }
  return (
    <div className="space-y-4">
      {[...groups.entries()].map(([side, rows]) => (
        <HolderColumn key={side} title={side} rows={rows.slice(0, 6)} tone="yes" />
      ))}
    </div>
  );
}

function HolderColumn({ title, rows, tone }: { title: string; rows: MarketDetail["holders"]; tone: "yes" | "no" }) {
  return (
    <div>
      <h3 className={cn("text-xs font-medium uppercase tracking-wide", tone === "no" ? "text-no" : "text-yes")}>{title}</h3>
      <ul className="mt-2 divide-y divide-line">
        {rows.length === 0 && <li className="py-2 text-sm text-muted">None yet</li>}
        {rows.slice(0, 8).map((holder) => (
          <li key={`${holder.user.username}-${holder.side}`} className="flex items-center justify-between gap-3 py-2 text-sm">
            <Link href={`/profile/${holder.user.username}`} className="flex items-center gap-2 hover:underline">
              <Avatar name={holder.user.name} color={holder.user.avatarColor} size={22} />
              {holder.user.name}
              {holder.user.isBot && <span className="rounded-full bg-pill px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-secondary">BOT</span>}
            </Link>
            <span className="num text-secondary">{formatShares(holder.shares)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function About({ market }: { market: MarketDetail }) {
  return (
    <div className="max-w-2xl" data-testid="about-panel">
      {market.disputes.length > 0 && (
        <>
          <h3 className="text-sm font-medium text-ink">Disputes</h3>
          <ul className="mt-2 space-y-2 text-sm text-secondary">
            {market.disputes.map((dispute) => (
              <li key={dispute.id}>
                <span className="font-medium text-ink">{dispute.user.name}</span> · {dispute.body}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className="mt-6 text-sm font-medium text-ink">Creator record</h3>
      <p className="mt-2 text-sm text-secondary" data-testid="creator-record">
        {market.creator.name} has resolved {market.creatorRecord.resolved} of {market.creatorRecord.created} markets.
      </p>
      {market.creatorRecord.recent.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {market.creatorRecord.recent.map((item) => (
            <li key={item.slug} className="flex justify-between gap-3">
              <Link href={`/market/${item.slug}`} className="min-w-0 truncate text-ink hover:underline">{item.question}</Link>
              <span className="shrink-0 text-secondary">{item.resolution}</span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="mt-6 text-sm font-medium text-ink">Pool mechanics</h3>
      <p className="mt-2 text-sm leading-relaxed text-secondary">
        {market.type === "POLL"
          ? "Polls do not use a pool. Each person has one changeable vote."
          : market.type === "MULTIPLE"
            ? "Multiple-choice prices use a fixed-product pool. Outcome odds sum to 100%. One answer pays 1 TP per share. There is no trading fee."
            : market.type === "INDEPENDENT"
              ? "Each answer is its own YES/NO pool. Prices do not sum to 100%, and more than one answer can resolve YES."
              : market.type === "SCALAR"
                ? "Higher and Lower trade a binary pool. The expected value is the low bound plus the long price times the range. There is no trading fee."
                : "Binary prices use CPMM-1. The weight p is fixed at creation. Buying mints a complete set, then removes shares from the side you bought. There is no trading fee."}
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <Stat label="Market ID" value={market.id} />
        <Stat label="Created" value={formatDateTime(market.createdAt)} />
        <Stat label="Closes" value={formatDateTime(market.closeAt)} />
        <Stat label="Liquidity" value={`${formatTp(market.liquidity)} TP`} />
        <Stat label="Pool cash" value={`${formatTp(market.pot)} TP`} />
        <Stat label="Volume" value={`${formatTp(market.volume)} TP`} />
        {market.type === "BINARY" && <Stat label="YES reserve" value={formatTp(market.poolYes)} />}
        {market.type === "BINARY" && <Stat label="NO reserve" value={formatTp(market.poolNo)} />}
        {market.type === "BINARY" && <Stat label="p" value={market.p.toFixed(4)} />}
        <Stat label="Traders" value={String(market.traders)} />
      </dl>
      {market.type === "MULTIPLE" && (
        <ul className="mt-4 space-y-1 text-sm text-secondary">
          {market.answers.map((answer) => (
            <li key={answer.id} className="flex justify-between gap-3">
              <span>{answer.text}</span>
              <span className="num">pool {formatTp(answer.pool)}</span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="mt-6 text-sm font-medium text-ink">Creator updates</h3>
      {market.updates.length === 0 && !market.resolutionNote && (
        <p className="mt-2 text-sm text-secondary">No updates yet.</p>
      )}
      <ul className="mt-2 space-y-3">
        {market.resolutionNote && (
          <li className="text-sm">
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Resolution</div>
            <p className="mt-1 text-secondary">{market.resolutionNote}</p>
          </li>
        )}
        {market.updates.map((update) => (
          <li key={update.id} className="text-sm">
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              {update.kind} · {formatDateTime(update.createdAt)}
            </div>
            <p className="mt-1 whitespace-pre-wrap text-secondary">{update.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ManageModal({ market, mode, onClose }: { market: MarketDetail; mode: "note" | "close"; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [description, setDescription] = useState(market.description);
  const [note, setNote] = useState("");
  const [closeAt, setCloseAt] = useState(market.closeAt.slice(0, 16));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function save() {
    setPending(true);
    setError(null);
    try {
      await postJson(`/api/markets/${market.slug}/manage`, mode === "close" ? { closeAt: new Date(closeAt).toISOString() } : { description, note });
      toast(mode === "close" ? "Close time updated" : "Update posted");
      onClose();
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update");
      setPending(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-4 sm:items-center">
      <button type="button" aria-label="Close editor" className="absolute inset-0 scrim" onClick={onClose} />
      <div className="surface relative z-10 w-full max-w-lg p-4" data-testid="manage-modal">
        <h2 className="text-sm font-medium text-ink">{mode === "close" ? "Change close time" : "Update the market"}</h2>
        {mode === "close" ? (
          <label className="mt-3 block text-sm text-secondary">
            Closes
            <input data-testid="manage-close" type="datetime-local" value={closeAt} onChange={(event) => setCloseAt(event.target.value)} className="field mt-1" />
          </label>
        ) : (
          <>
            <label className="mt-3 block text-sm text-secondary">
              Resolution criteria
              <textarea data-testid="manage-description" value={description} onChange={(event) => setDescription(event.target.value)} className="field mt-1 min-h-28" />
            </label>
            <label className="mt-3 block text-sm text-secondary">
              Update note
              <textarea data-testid="manage-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="What changed, and why" className="field mt-1 min-h-20" />
            </label>
          </>
        )}
        {error && <p className="mt-2 text-sm text-no">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" data-testid="manage-save" disabled={pending} onClick={() => void save()}>
            {pending ? "Saving" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-pill px-3 py-2">
      <dt className="text-[11px] uppercase tracking-wide text-muted">{label}</dt>
      <dd className="num mt-1 text-ink">{value}</dd>
    </div>
  );
}

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3.5L6 20V5a1 1 0 0 1 1-1Z" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="6" cy="12" r="2.2" />
      <circle cx="17" cy="6.5" r="2.2" />
      <circle cx="17" cy="17.5" r="2.2" />
      <path d="M8 11.2 15 7.4M8 12.8l7 3.8" />
    </svg>
  );
}

function AlertBellIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <path d="M6 16h12l-1.2-2.2a6 6 0 0 1-.8-3V9a4 4 0 1 0-8 0v1.8a6 6 0 0 1-.8 3L6 16Z" />
      <path d="M10 16a2 2 0 0 0 4 0" />
    </svg>
  );
}

function MoreDotsIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <circle cx="6" cy="12" r="1.35" />
      <circle cx="12" cy="12" r="1.35" />
      <circle cx="18" cy="12" r="1.35" />
    </svg>
  );
}
