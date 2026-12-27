"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QUICK_AMOUNTS } from "@/lib/constants";
import { postJson } from "@/lib/client";
import { cn, formatCents, formatPercent, formatShares, formatSignedTp, formatTp, resolutionLabel } from "@/lib/format";
import { previewBuy, previewSell, type TradePreview } from "@/lib/trade-preview";
import { formatScalarMeasure, scalarEstimate, scalarSideLabel } from "@/lib/scalar";
import type { MarketDetail } from "@/lib/types";
import { useI18n } from "./lang";
import { marketPhase, priceImpactPoints } from "@/lib/lifecycle";

type Preview = TradePreview;

export function BetPanel({
  market,
  balance,
  tradingBalance = null,
  signedIn,
  selectedAnswerId,
  onSelectAnswer,
  onOptimistic,
  blocked = false,
  initialOutcome,
  compact = false,
}: {
  market: MarketDetail;
  balance: number | null;
  tradingBalance?: number | null;
  signedIn: boolean;
  selectedAnswerId?: string;
  onSelectAnswer?: (id: string) => void;
  onOptimistic?: (patch: { probability: number; answerId?: string; answers?: { id: string; probability: number }[]; estimate?: number } | null) => void;
  blocked?: boolean;
  initialOutcome?: "YES" | "NO";
  compact?: boolean;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const phase = marketPhase(market.closeAt, market.resolution);
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [outcome, setOutcome] = useState<"YES" | "NO">(initialOutcome === "NO" ? "NO" : "YES");
  const [orderType, setOrderType] = useState<"MARKET" | "LIMIT">("MARKET");
  const [limitPct, setLimitPct] = useState(45);
  const [internalAnswer, setInternalAnswer] = useState(
    [...market.answers].sort((a, b) => b.probability - a.probability)[0]?.id ?? "",
  );
  const answerId = selectedAnswerId || internalAnswer;
  function setAnswerId(id: string) {
    setInternalAnswer(id);
    onSelectAnswer?.(id);
  }
  const [amount, setAmount] = useState("50");
  const [shareText, setShareText] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [shownWallet, setShownWallet] = useState<number | null>(balance);
  const [shownFast, setShownFast] = useState<number | null>(tradingBalance);
  const [fastMode, setFastMode] = useState<"deposit" | "withdraw" | null>(null);
  const [fastAmount, setFastAmount] = useState("50");
  const [status, setStatus] = useState<"pending" | "confirmed" | null>(null);
  const [positionPreview, setPositionPreview] = useState<string | null>(null);
  useEffect(() => setShownWallet(balance), [balance]);
  useEffect(() => setShownFast(tradingBalance), [tradingBalance]);

  const binaryLike = market.type === "BINARY" || market.type === "SCALAR";
  const binaryHolding = market.holdings.find((holding) => holding.answerId === "") ?? null;
  const answerHolding = market.holdings.find((holding) => holding.answerId === answerId) ?? null;
  const heldShares = binaryLike
    ? outcome === "YES"
      ? binaryHolding?.sharesYes ?? 0
      : binaryHolding?.sharesNo ?? 0
    : market.type === "INDEPENDENT"
      ? outcome === "YES"
        ? answerHolding?.sharesYes ?? 0
        : answerHolding?.sharesNo ?? 0
      : answerHolding?.shares ?? 0;
  const heldBasis = binaryLike
    ? outcome === "YES"
      ? binaryHolding?.costBasisYes ?? 0
      : binaryHolding?.costBasisNo ?? 0
    : market.type === "INDEPENDENT"
      ? outcome === "YES"
        ? answerHolding?.costBasisYes ?? 0
        : answerHolding?.costBasisNo ?? 0
      : answerHolding?.costBasisYes ?? 0;

  const stake = Number(amount);
  const selling = shareText === "" ? 0 : Number(shareText);

  const preview = useMemo(() => {
    if (market.resolution || (orderType === "LIMIT" && market.type !== "POLL" && side === "BUY")) return null;
    if (side === "BUY") return previewBuy(market, { stake, outcome, answerId });
    return previewSell(market, { shares: selling, outcome, answerId, heldShares, heldBasis });
  }, [answerId, heldBasis, heldShares, market, orderType, outcome, selling, side, stake]);

  const resolved = resolutionLabel(market.resolution, market.resolutionProb, market.answers, market.type);
  const payoutLabel =
    market.type === "SCALAR"
      ? outcome === "YES"
        ? "Payout if Higher"
        : "Payout if Lower"
      : market.type === "INDEPENDENT"
        ? outcome === "YES"
          ? "Payout if this answer is YES"
          : "Payout if this answer is NO"
        : market.type === "BINARY"
          ? outcome === "YES"
            ? t("payoutYes")
            : t("payoutNo")
          : "Payout if this answer wins";

  async function moveFast() {
    const amount = Number(fastAmount);
    if (!(amount >= 1) || !fastMode) return;
    setError(null);
    try {
      const result = await postJson<{ trading: number; wallet: number }>("/api/trading-balance", { action: fastMode, amount, key: `${fastMode}-${Date.now()}` });
      setShownFast(result.trading);
      setShownWallet(result.wallet);
      setFastMode(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not move TP");
    }
  }

  async function submit() {
    setError(null);
    setNote(null);
    if (!signedIn) {
      router.push(`/signin?next=/market/${market.slug}`);
      return;
    }
    if (busy.current) return;
    busy.current = true;
    const marketOrder = !(side === "BUY" && orderType === "LIMIT" && market.type !== "POLL" && market.type !== "INDEPENDENT");
    const snapshot = { wallet: shownWallet, fast: shownFast };
    if (!marketOrder) setPending(true);
    try {
      if (!marketOrder) {
        const result = await postJson<{ status: string; remaining: number; probability: number }>(`/api/markets/${market.slug}/limit`, {
          amount: stake,
          outcome: binaryLike ? outcome : undefined,
          answerId: binaryLike ? undefined : answerId,
          limitProb: limitPct / 100,
        });
        setNote(
          result.status === "FILLED"
            ? `Limit filled · market now ${formatPercent(result.probability, 1)}`
            : result.remaining < stake
              ? `Partly filled · ${formatTp(result.remaining)} TP still resting at ${limitPct}%`
              : `Limit resting at ${limitPct}%`,
        );
      } else if (side === "BUY" && preview) {
        const useFast = shownFast !== null && shownFast + 1e-9 >= stake;
        if (useFast) setShownFast((shownFast ?? 0) - stake);
        else if (shownWallet !== null) setShownWallet(shownWallet - stake);
        setStatus("pending");
        setPositionPreview(`Position preview · ${formatShares(preview.shares)} ${binaryLike ? (market.type === "SCALAR" ? (outcome === "YES" ? "Higher" : "Lower") : outcome) : market.type === "INDEPENDENT" ? `${market.answers.find((answer) => answer.id === answerId)?.text ?? "answer"} ${outcome}` : "chosen"}`);
        onOptimistic?.({
          probability: preview.after,
          answerId: binaryLike ? undefined : answerId,
          answers: preview.answersAfter,
          estimate: preview.estimateAfter,
        });
        const result = await postJson<{ shares: number; probAfter: number; outcome: string; balance: number | null; tradingBalance: number | null }>(
          `/api/markets/${market.slug}/bet`,
          {
            amount: stake,
            outcome: binaryLike || market.type === "INDEPENDENT" ? outcome : undefined,
            answerId: binaryLike ? undefined : answerId,
            before: preview.before,
          },
        );
        if (typeof result.balance === "number") setShownWallet(result.balance);
        if (typeof result.tradingBalance === "number") setShownFast(result.tradingBalance);
        setPositionPreview(`Position · ${formatShares(result.shares)} ${market.type === "SCALAR" ? scalarSideLabel(result.outcome) : result.outcome}`);
        setStatus("confirmed");
        onOptimistic?.({
          probability: result.probAfter,
          answerId: binaryLike ? undefined : answerId,
          answers: preview.answersAfter,
          estimate: market.type === "SCALAR" && market.scalar ? scalarEstimate(result.probAfter, market.scalar.low, market.scalar.high) : undefined,
        });
        setNote(
          market.type === "SCALAR" && market.scalar
            ? `Filled ${formatShares(result.shares)} ${scalarSideLabel(result.outcome)} · now ${formatScalarMeasure(scalarEstimate(result.probAfter, market.scalar.low, market.scalar.high), market.scalar.unit)}`
            : `Filled ${formatShares(result.shares)} ${result.outcome} · now ${formatPercent(result.probAfter, 1)}`,
        );
        const posted = comment.trim();
        setAmount("50");
        if (posted) {
          setComment("");
          void postJson(`/api/markets/${market.slug}/comments`, { body: posted })
            .then(() => router.refresh())
            .catch(() => setError("The trade filled, but the comment was not posted."));
        }
      } else if (preview) {
        const shares = Math.min(selling, heldShares);
        if (shownFast !== null && preview.proceeds) setShownFast(shownFast + preview.proceeds);
        setStatus("pending");
        setPositionPreview(`Selling ${formatShares(shares)} · about ${formatTp(preview.proceeds ?? preview.payout)} TP`);
        onOptimistic?.({
          probability: preview.after,
          answerId: binaryLike ? undefined : answerId,
          answers: preview.answersAfter,
          estimate: preview.estimateAfter,
        });
        const result = await postJson<{ amount: number; probAfter: number; realizedPnl: number; tradingBalance?: number | null }>(`/api/markets/${market.slug}/sell`, {
          shares,
          outcome: binaryLike || market.type === "INDEPENDENT" ? outcome : undefined,
          answerId: binaryLike ? undefined : answerId,
        });
        if (typeof result.tradingBalance === "number") setShownFast(result.tradingBalance);
        setPositionPreview(`Sold · ${formatTp(result.amount)} TP`);
        setStatus("confirmed");
        onOptimistic?.({
          probability: result.probAfter,
          answerId: binaryLike ? undefined : answerId,
          answers: preview.answersAfter,
          estimate: market.type === "SCALAR" && market.scalar ? scalarEstimate(result.probAfter, market.scalar.low, market.scalar.high) : undefined,
        });
        setNote(`Sold for ${formatTp(result.amount)} TP · ${formatSignedTp(result.realizedPnl)} realized`);
        setShareText("");
      }
      router.refresh();
    } catch (caught) {
      setShownWallet(snapshot.wallet);
      setShownFast(snapshot.fast);
      setStatus(null);
      setPositionPreview(null);
      onOptimistic?.(null);
      setError(caught instanceof Error ? caught.message : "Trade failed");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  if (phase === "awaiting") {
    return (
      <section className="surface feature p-4" data-testid="bet-panel">
        <h2 className="text-sm font-medium text-ink">Closed, awaiting resolution</h2>
        <p className="mt-2 text-sm leading-relaxed text-secondary">Trading stopped at the close. The creator still has to settle the market.</p>
      </section>
    );
  }
  if (blocked) {
    return (
      <section className="surface feature p-4" data-testid="bet-blocked">
        <h2 className="text-sm font-medium text-ink">Betting closed for you</h2>
        <p className="mt-2 text-sm leading-relaxed text-secondary">The creator has blocked themselves from betting in this market.</p>
      </section>
    );
  }

  if (resolved) {
    return (
      <section className="surface feature p-4">
        <h2 className="text-sm font-medium text-ink">{resolved}</h2>
        <p className="mt-2 text-sm leading-relaxed text-secondary">
          Trading is closed. Winning shares paid 1 TP each, a percentage resolution paid the stated fraction, and a cancellation returned net stakes.
        </p>
        {market.resolutionNote && <p className="mt-3 text-sm text-ink">{market.resolutionNote}</p>}
      </section>
    );
  }

  return (
    <section className={cn("surface feature min-w-0", compact ? "overflow-x-clip p-3" : "overflow-x-hidden p-4")} data-testid="bet-panel">
      <p className={cn("kicker text-sm font-medium", compact ? "mb-2" : "mb-3")}>
        <span className="index">02 / </span>{t("trade")}
      </p>
      <div className="seg" role="group" aria-label="Side">
        {(["BUY", "SELL"] as const).map((item) => (
          <button
            key={item}
            type="button"
            data-testid={item === "BUY" ? "side-buy" : "side-sell"}
            aria-pressed={side === item}
            onClick={() => {
              setSide(item);
              setError(null);
              if (item === "SELL" && !binaryLike) {
                const held = market.holdings.find((holding) => holding.shares > 0.01 || holding.sharesYes > 0.01 || holding.sharesNo > 0.01);
                if (held) setAnswerId(held.answerId);
                if (held && market.type === "INDEPENDENT") {
                  if (held.sharesYes <= 0.01 && held.sharesNo > 0.01) setOutcome("NO");
                  if (held.sharesNo <= 0.01 && held.sharesYes > 0.01) setOutcome("YES");
                }
              }
              if (item === "SELL" && binaryLike) {
                const holding = market.holdings.find((itemHolding) => itemHolding.answerId === "");
                if (holding && holding.sharesYes <= 0.01 && holding.sharesNo > 0.01) setOutcome("NO");
                if (holding && holding.sharesNo <= 0.01 && holding.sharesYes > 0.01) setOutcome("YES");
              }
            }}
            className="seg-btn"
          >
            {item === "BUY" ? t("buy") : t("sell")}
          </button>
        ))}
      </div>

      {market.type === "SCALAR" && market.scalar ? (
        <div className={cn("rounded-lg bg-pill px-3 py-2", compact ? "mt-2" : "mt-3")} data-testid="scalar-desk">
          <div className="text-[11px] uppercase tracking-wide text-muted">Expected value</div>
          <div className="mt-1 flex items-center justify-between gap-3 text-sm">
            <span className="font-medium">{market.scalar.label}</span>
            <span className="num min-w-0 break-words text-right">{formatScalarMeasure(market.scalar.estimate, market.scalar.unit)}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-card">
            <div
              className="h-full rounded-full bg-action"
              style={{ width: `${Math.max(2, Math.min(100, ((market.scalar.estimate - market.scalar.low) / Math.max(1e-9, market.scalar.high - market.scalar.low)) * 100))}%` }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-muted">
            <span className="min-w-0 break-words">{formatScalarMeasure(market.scalar.low, market.scalar.unit)}</span>
            <span className="min-w-0 break-words text-right">{formatScalarMeasure(market.scalar.high, market.scalar.unit)}</span>
          </div>
          {!compact && (
          <p className="mt-2 text-[11px] leading-snug text-muted">
            Higher pays (final − {formatScalarMeasure(market.scalar.low, market.scalar.unit)}) / ({formatScalarMeasure(market.scalar.high, market.scalar.unit)} − {formatScalarMeasure(market.scalar.low, market.scalar.unit)}) TP per share. Lower pays the rest.
          </p>
          )}
        </div>
      ) : null}

      {binaryLike || market.type === "INDEPENDENT" ? (
        <div className="seg mt-3" role="group" aria-label="Outcome">
          <button
            type="button"
            data-testid="outcome-yes"
            aria-pressed={outcome === "YES"}
            onClick={() => setOutcome("YES")}
            className="seg-btn"
          >
            {market.type === "SCALAR" ? "Higher" : t("yes")}{" "}
            {formatCents(
              market.type === "INDEPENDENT"
                ? market.answers.find((answer) => answer.id === answerId)?.probability ?? market.probability
                : market.type === "SCALAR" && market.scalar
                  ? (market.scalar.estimate - market.scalar.low) / Math.max(1e-9, market.scalar.high - market.scalar.low)
                  : market.probability,
            )}
          </button>
          <button
            type="button"
            data-testid="outcome-no"
            aria-pressed={outcome === "NO"}
            onClick={() => setOutcome("NO")}
            className="seg-btn seg-no"
          >
            {market.type === "SCALAR" ? "Lower" : t("no")}{" "}
            {formatCents(
              1 -
                (market.type === "INDEPENDENT"
                  ? market.answers.find((answer) => answer.id === answerId)?.probability ?? market.probability
                  : market.type === "SCALAR" && market.scalar
                    ? (market.scalar.estimate - market.scalar.low) / Math.max(1e-9, market.scalar.high - market.scalar.low)
                    : market.probability),
            )}
          </button>
        </div>
      ) : (
        <SelectedOutcome market={market} answerId={answerId} />
      )}

      {market.type === "INDEPENDENT" && <SelectedOutcome market={market} answerId={answerId} />}
      {market.type === "MULTIPLE" && (
        <p className="mt-2 text-[11px] leading-snug text-muted">Single winner: the chosen answer pays 1 TP per share. The others pay 0.</p>
      )}
      {market.type === "INDEPENDENT" && (
        <p className="mt-2 text-[11px] leading-snug text-muted">Multiple winners: each answer resolves YES or NO on its own. Prices do not have to sum to 100%.</p>
      )}

      {market.type !== "POLL" && market.type !== "INDEPENDENT" && side === "BUY" && (
        <div className="seg mt-3" role="group" aria-label="Order type">
          {(["MARKET", "LIMIT"] as const).map((item) => (
            <button
              key={item}
              type="button"
              data-testid={item === "MARKET" ? "order-market" : "order-limit"}
              aria-pressed={orderType === item}
              onClick={() => setOrderType(item)}
              className="seg-btn"
            >
              {item === "MARKET" ? t("marketOrder") : t("limitOrder")}
            </button>
          ))}
        </div>
      )}

      {market.type !== "POLL" && market.type !== "INDEPENDENT" && side === "BUY" && orderType === "LIMIT" && (
        <label className="mt-3 block text-xs text-secondary">
          Limit · <span className="num text-ink">{limitPct}%</span>
          <input
            data-testid="limit-prob"
            type="range"
            min={1}
            max={99}
            value={limitPct}
            onChange={(event) => setLimitPct(Number(event.target.value))}
            className="mt-1 w-full"
          />
          <span className="mt-1 block text-[11px] text-muted">
            {market.type === "BINARY" || market.type === "SCALAR"
              ? outcome === "YES"
                ? market.type === "SCALAR"
                  ? "Buys Higher while the long price is below this."
                  : "Buys YES while the price is below this."
                : market.type === "SCALAR"
                  ? "Buys Lower while that price is below this."
                  : "Buys NO while that price is below this."
              : `Buys ${market.answers.find((answer) => answer.id === answerId)?.text ?? "this answer"} while its price is below this.`}
          </span>
        </label>
      )}

      {side === "BUY" ? (
        <>
          <label className={cn("block text-sm text-secondary", compact ? "mt-3" : "mt-4")}>
            {t("amount")}
            <span className="relative mt-1 block">
              <input
                data-testid="bet-amount"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                className="field num pr-10 text-base"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">TP</span>
            </span>
          </label>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK_AMOUNTS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={Number(amount) === value}
                onClick={() => setAmount(String(value))}
                className="seg-chip"
              >
                {value}
              </button>
            ))}
            {balance !== null && (
              <button
                type="button"
                aria-pressed={Number(amount) === Math.floor(balance)}
                onClick={() => setAmount(String(Math.floor(balance)))}
                className="seg-chip"
              >
                {t("max")}
              </button>
            )}
          </div>
        </>
      ) : heldShares <= 0.01 ? (
        <p className="mt-4 text-sm text-secondary">{t("noSharesYet")}</p>
      ) : (
        <>
          <label className="mt-4 block text-xs text-secondary">
            {t("sharesToSell")}
            <span className="mt-0.5 block text-[11px] text-muted">{t("youHold")} {formatShares(heldShares)}</span>
            <input
              data-testid="sell-amount"
              value={shareText}
              onChange={(event) => setShareText(event.target.value)}
              inputMode="decimal"
              className="field num mt-1 text-base"
            />
          </label>
          <div className="mt-2 flex gap-1.5">
            {[0.25, 0.5, 1].map((part) => {
              const shares = String(Math.floor(heldShares * part * 1000) / 1000);
              return (
                <button
                  key={part}
                  type="button"
                  aria-pressed={shareText === shares}
                  onClick={() => setShareText(shares)}
                  className="seg-chip"
                >
                  {part === 1 ? t("max") : `${part * 100}%`}
                </button>
              );
            })}
          </div>
        </>
      )}

      {preview && (
        <dl className={cn("space-y-2 border-t border-line pt-3 text-sm", compact ? "mt-3" : "mt-4")}>
          <Line label={side === "BUY" ? t("avgPrice") : t("proceeds")} value={side === "BUY" ? formatCents(preview.cost / preview.shares) : `${formatTp(preview.proceeds ?? 0)} TP`} />
          <Line label={t("shares")} value={formatShares(preview.shares)} />
          <Line
            label={market.type === "SCALAR" ? "Expected value" : t("probability")}
            value={
              market.type === "SCALAR" && market.scalar
                ? `${formatScalarMeasure(market.scalar.estimate, market.scalar.unit)} → ${formatScalarMeasure(preview.estimateAfter ?? scalarEstimate(preview.after, market.scalar.low, market.scalar.high), market.scalar.unit)}`
                : `${formatPercent(preview.before, 1)} → ${formatPercent(preview.after, 1)}`
            }
          />
          <Line label={t("priceImpact")} value={`${priceImpactPoints(preview.before, preview.after) > 0 ? "+" : ""}${priceImpactPoints(preview.before, preview.after)} ${t("pts")}`} />
          {side === "BUY" ? (
            <>
              <Line label={payoutLabel} value={`${formatTp(preview.payout)} TP`} />
              <Line label={t("profitIfRight")} value={`${formatSignedTp(preview.payout - preview.cost)} TP`} tone={preview.payout - preview.cost} />
              <Line label={t("roi")} value={`${preview.payout - preview.cost >= 0 ? "+" : ""}${(((preview.payout - preview.cost) / preview.cost) * 100).toFixed(0)}%`} tone={preview.payout - preview.cost} />
            </>
          ) : (
            <Line label={t("realizedPnl")} value={`${formatSignedTp(preview.pnl ?? 0)} TP`} tone={preview.pnl ?? 0} />
          )}
        </dl>
      )}

      {side === "BUY" && (shownFast !== null ? stake > (shownFast ?? 0) + (shownWallet ?? 0) + 1e-6 : balance !== null && stake > balance + 1e-6) && (
        <p className="mt-3 text-sm text-no">{t("notEnough")}</p>
      )}
      {error && <p className="mt-3 text-sm text-no">{error}</p>}
      {note && <p className="mt-3 text-sm text-yes" data-testid="trade-note">{note}</p>}

      {signedIn && side === "BUY" && orderType === "MARKET" && (
        <input
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder={t("commentWith")}
          className="field mt-3"
          data-testid="bet-comment"
        />
      )}

      {signedIn ? (
        <button
          type="button"
          data-testid="bet-submit"
          disabled={
            (orderType === "LIMIT" && pending) ||
            (side === "BUY" &&
              (shownFast !== null ? stake > (shownFast ?? 0) + (shownWallet ?? 0) + 1e-6 : shownWallet !== null && stake > shownWallet + 1e-6)) ||
            (orderType === "LIMIT" && market.type !== "POLL" && market.type !== "INDEPENDENT" && side === "BUY" ? !(stake >= 1) : !preview)
          }
          onClick={() => void submit()}
          className={cn("btn-primary h-11 w-full text-base", compact ? "sticky bottom-0 z-10 mt-3" : "mt-4")}
        >
          {pending
            ? t("submitting")
            : side === "SELL"
              ? t("sellShares")
              : orderType === "LIMIT" && market.type !== "POLL" && market.type !== "INDEPENDENT"
                ? t("placeLimit")
                : market.type === "SCALAR"
                  ? `${t("buy")} ${outcome === "YES" ? "Higher" : "Lower"}`
                  : market.type === "BINARY" || market.type === "INDEPENDENT"
                    ? `${t("buy")} ${outcome === "YES" ? t("yes") : t("no")}`
                    : t("buyShares")}
        </button>
      ) : (
        <Link href={`/signin?next=/market/${market.slug}`} className={cn("btn-primary h-11 w-full text-base", compact ? "sticky bottom-0 z-10 mt-3" : "mt-4")}>
          {t("signInTrade")}
        </Link>
      )}
      {status && (
        <p className="mt-3 text-sm text-secondary" data-testid="trade-status">
          {status === "pending" ? "Pending on-chain…" : "Confirmed"}
        </p>
      )}
      {positionPreview && <p className="mt-1 text-xs text-muted" data-testid="position-preview">{positionPreview}</p>}
      {shownFast !== null ? (
        <div className="mt-3 rounded-lg bg-pill px-3 py-2" data-testid="fast-balance">
          <div className="flex items-center justify-between gap-2 text-xs text-secondary">
            <span>Fast <span className="num text-ink">{formatTp(shownFast)} TP</span></span>
            <span>Wallet <span className="num text-ink">{formatTp(shownWallet ?? 0)} TP</span></span>
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" data-testid="fast-deposit" className={cn("btn h-8 flex-1 text-xs", fastMode === "deposit" ? "bg-card text-ink" : "text-secondary")} onClick={() => setFastMode(fastMode === "deposit" ? null : "deposit")}>
              Deposit
            </button>
            <button type="button" data-testid="fast-withdraw" className={cn("btn h-8 flex-1 text-xs", fastMode === "withdraw" ? "bg-card text-ink" : "text-secondary")} onClick={() => setFastMode(fastMode === "withdraw" ? null : "withdraw")}>
              Withdraw
            </button>
          </div>
          {fastMode && (
            <div className="mt-2 flex gap-2">
              <input value={fastAmount} onChange={(event) => setFastAmount(event.target.value)} inputMode="decimal" className="field h-9" data-testid="fast-amount" aria-label={fastMode === "deposit" ? "Deposit amount" : "Withdraw amount"} />
              <button type="button" className="btn h-9 shrink-0 bg-card px-3 text-sm text-ink" data-testid="fast-move" onClick={() => void moveFast()}>
                {fastMode === "deposit" ? "Add" : "Move"}
              </button>
            </div>
          )}
          {shownFast <= 1e-9 && side === "BUY" && <p className="mt-2 text-[11px] leading-snug text-muted">Fund Fast balance for 1-round trades. A wallet buy still works.</p>}
        </div>
      ) : (
        balance !== null && (
          <p className="mt-2 text-center text-xs text-muted">
            {t("balanceWord")} <span className="num text-secondary">{formatTp(balance)} TP</span>
          </p>
        )
      )}
      <OpenOrders market={market} />
    </section>
  );
}

function SelectedOutcome({ market, answerId }: { market: MarketDetail; answerId: string }) {
  const { t } = useI18n();
  const answer = market.answers.find((item) => item.id === answerId) ?? market.answers[0];
  if (!answer) return null;
  return (
    <div className="mt-3 rounded-lg bg-pill px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-muted">{t("selectedOutcome")}</div>
      <div className="mt-1 flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">{answer.text}</span>
        <span className="num">{formatPercent(answer.probability, 1)}</span>
      </div>
    </div>
  );
}

function OpenOrders({ market }: { market: MarketDetail }) {
  const { t } = useI18n();
  const router = useRouter();
  const mine = market.limitOrders.filter((order) => order.mine);
  if (!mine.length && market.limitOrders.length === 0) return null;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted [word-spacing:0.28em]">{t("openLimits")}</h3>
      <ul className="mt-2 space-y-2">
        {market.limitOrders.map((order) => (
          <li key={order.id} className="flex items-center justify-between gap-2 text-xs">
            <span className="num text-secondary">
              {order.outcome} ≤ {formatPercent(order.limitProb)} · {formatTp(order.remaining)} TP
              {order.mine ? "" : ` · ${order.user.name}`}
            </span>
            {order.mine && (
              <button
                type="button"
                data-testid={`cancel-order-${order.id}`}
                className="text-ink hover:underline"
                onClick={async () => {
                  await postJson(`/api/orders/${order.id}/cancel`);
                  router.refresh();
                }}
              >
                {t("cancel")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Line({ label, value, tone }: { label: string; value: string; tone?: number }) {
  const color = tone === undefined ? "text-ink" : tone > 0.004 ? "text-yes" : tone < -0.004 ? "text-no" : "text-ink";
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="min-w-0 shrink text-secondary">{label}</dt>
      <dd className={cn("num min-w-0 break-words text-right font-medium", color)}>{value}</dd>
    </div>
  );
}
