"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "./avatar";
import { useToast } from "./shell";
import { TOPICS } from "@/lib/constants";
import { postJson } from "@/lib/client";
import { cn, formatCents, formatClose, formatPercent, formatShares, formatTp, resolutionLabel } from "@/lib/format";
import type { MarketCard as Card } from "@/lib/types";

export function MarketCard({ market, signedIn }: { market: Card; signedIn: boolean }) {
  const topicId = TOPICS.find((topic) => topic.label === market.topic)?.id ?? "all";
  const leader = [...market.answers].sort((a, b) => b.probability - a.probability)[0];
  const headline = market.type !== "BINARY" && leader ? leader.probability : market.probability;
  const headlineLabel = market.type !== "BINARY" && leader ? leader.text : "chance";
  const resolved = resolutionLabel(market.resolution, market.resolutionProb, market.answers, market.type);

  return (
    <article className="tile surface relative p-4" data-testid="market-card" data-slug={market.slug}>
      <div className="flex gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-secondary">
            <Avatar name={market.creator.name} color={market.creator.avatarColor} size={22} />
            <Link href={`/profile/${market.creator.username}`} className="font-medium text-ink hover:underline">
              {market.creator.name}
            </Link>
            <span className="text-muted">·</span>
            <Link href={`/?topic=${topicId}&fy=0`} className="hover:text-ink">
              {market.topic}
            </Link>
          </div>
          <Link href={`/market/${market.slug}`} className="mt-1.5 block text-[15.5px] font-medium leading-snug text-ink">
            {market.question}
          </Link>
          {market.type !== "BINARY" ? (
            <div className="mt-3 space-y-1.5">
              {market.answers
                .slice()
                .sort((a, b) => (market.type === "NUMERIC" ? 0 : b.probability - a.probability))
                .slice(0, market.type === "NUMERIC" ? 4 : 3)
                .map((answer) => (
                  <div key={answer.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="truncate text-secondary">{answer.text}</div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-pill">
                        <div className="h-full rounded-full bg-action" style={{ width: `${Math.max(2, answer.probability * 100)}%` }} />
                      </div>
                    </div>
                    <span className="num text-ink">{formatPercent(answer.probability)}</span>
                  </div>
                ))}
            </div>
          ) : (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-pill">
              <div className="h-full rounded-full bg-action" style={{ width: `${Math.max(1.5, market.probability * 100)}%` }} />
            </div>
          )}
          <div className="mt-3">
            {resolved ? (
              <span className="inline-flex rounded-full bg-pill px-2.5 py-1 text-xs font-medium text-ink">{resolved}</span>
            ) : market.type === "BINARY" ? (
              <QuickBet market={market} signedIn={signedIn} />
            ) : market.type === "POLL" ? (
              <Link href={`/market/${market.slug}`} className="btn-primary h-8 px-3 text-[13px]">
                Vote
              </Link>
            ) : (
              <Link href={`/market/${market.slug}`} className="btn-primary h-8 px-3 text-[13px]">
                Trade
              </Link>
            )}
          </div>
          <p className="mt-2.5 text-xs text-secondary">
            <span className="num">{formatTp(market.volume, "compact")} TP vol</span>
            <span className="text-muted"> · </span>
            <span className="num">{market.traders} traders</span>
            <span className="text-muted"> · </span>
            {formatClose(market.closeAt)}
          </p>
        </div>
        <Link href={`/market/${market.slug}`} className="flex shrink-0 flex-col items-end pt-5 text-right">
          <ProbArc value={headline} />
          <div className="figure num mt-1 text-[28px] font-medium leading-none tracking-tight">{formatPercent(headline)}</div>
          <ChangePill change={market.change24h} />
          <Sparkline values={market.spark} />
          <div className="mt-1 max-w-[88px] truncate text-[11px] uppercase tracking-wide text-muted">{headlineLabel}</div>
        </Link>
      </div>
    </article>
  );
}

function ProbArc({ value }: { value: number }) {
  const radius = 16;
  const circ = 2 * Math.PI * radius;
  const dash = circ * Math.min(1, Math.max(0, value));
  return (
    <svg width="42" height="42" viewBox="0 0 42 42" aria-hidden>
      <circle cx="21" cy="21" r={radius} fill="none" stroke="var(--line)" strokeWidth="1.25" />
      <circle
        cx="21"
        cy="21"
        r={radius}
        fill="none"
        stroke="var(--action)"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circ - dash}`}
        transform="rotate(-90 21 21)"
        className="arc-draw"
      />
    </svg>
  );
}

function ChangePill({ change }: { change: number | null }) {
  if (change === null || Math.abs(change) < 0.005) return null;
  const up = change > 0;
  return (
    <span className={cn("num mt-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium", up ? "bg-yesTint text-yes" : "bg-noTint text-no")}>
      {up ? "+" : ""}
      {Math.round(change * 100)}%
    </span>
  );
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.02, max - min);
  const width = 72;
  const height = 22;
  const d = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 2) - 1;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const up = values[values.length - 1] >= values[0];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="mt-1" aria-hidden>
      <path d={d} fill="none" stroke={up ? "var(--yes)" : "var(--no)"} strokeWidth="1.4" />
    </svg>
  );
}

function QuickBet({ market, signedIn }: { market: Card; signedIn: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState<"YES" | "NO" | null>(null);
  const [amount, setAmount] = useState("10");
  const [pending, setPending] = useState(false);

  async function submit() {
    if (!signedIn) {
      router.push(`/signin?next=/market/${market.slug}`);
      return;
    }
    const stake = Number(amount);
    if (!open || !(stake >= 1)) return;
    setPending(true);
    try {
      const result = await postJson<{ shares: number; probAfter: number; outcome: string }>(`/api/markets/${market.slug}/bet`, {
        amount: stake,
        outcome: open,
      });
      toast(`Bought ${formatShares(result.shares)} ${result.outcome} · now ${formatPercent(result.probAfter)}`);
      setOpen(null);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Bet failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid={`quick-yes-${market.slug}`}
          className={cn("btn-yes h-8 px-3 text-[13px]", open === "YES" && "ring-1 ring-yes")}
          onClick={() => setOpen(open === "YES" ? null : "YES")}
        >
          Yes {formatCents(market.probability)}
        </button>
        <button
          type="button"
          data-testid={`quick-no-${market.slug}`}
          className={cn("btn-no h-8 px-3 text-[13px]", open === "NO" && "ring-1 ring-no")}
          onClick={() => setOpen(open === "NO" ? null : "NO")}
        >
          No {formatCents(1 - market.probability)}
        </button>
      </div>
      {open && (
        <form
          className="mt-2 flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <input
            aria-label="Stake"
            data-testid={`quick-amount-${market.slug}`}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputMode="decimal"
            className="field h-8 w-24 num"
          />
          <button type="submit" disabled={pending} data-testid={`quick-confirm-${market.slug}`} className="btn-primary h-8 px-3 text-[13px]">
            {pending ? "Betting" : signedIn ? `Bet ${open}` : "Sign in"}
          </button>
        </form>
      )}
    </div>
  );
}
