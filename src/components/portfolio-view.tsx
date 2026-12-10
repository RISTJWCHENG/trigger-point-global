"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "./avatar";
import { MarketCard } from "./market-card";
import { useToast } from "./shell";
import { postJson } from "@/lib/client";
import { useI18n } from "./lang";
import { cn, formatDay, formatDateTime, formatPercent, formatShares, formatSignedTp, formatTp } from "@/lib/format";
import type { PortfolioData } from "@/lib/types";

const tabs = ["positions", "trades", "created", "saved"] as const;

export function PortfolioView({ data }: { data: PortfolioData }) {
  const { t } = useI18n();
  const labels = { positions: t("positionsTab"), trades: t("tradesTab"), created: t("createdTab"), saved: t("saved") };
  const [tab, setTab] = useState<(typeof tabs)[number]>("positions");
  const visible = data.isOwn ? tabs : tabs.filter((item) => item !== "saved");
  const profitTone = data.profit > 0.5 ? "text-yes" : data.profit < -0.5 ? "text-no" : "text-ink";

  return (
    <div className="mx-auto min-w-0 max-w-[980px] px-4 py-6 lg:px-8">
      <div className="flex items-center gap-3">
        <Avatar name={data.user.name} color={data.user.avatarColor} size={48} />
        <div>
          <h1 className="text-2xl font-medium tracking-tight">{data.user.name}</h1>
          <p className="text-sm text-secondary">
            @{data.user.username}
            <span className="text-muted"> · </span>
            {t("joined")} {formatDay(data.user.createdAt)}
          </p>
        </div>
      </div>
      {data.user.bio && <p className="mt-3 max-w-xl text-sm text-secondary">{data.user.bio}</p>}
      <ProfileSocial data={data} />

      {data.worth.length > 1 && <WorthChart points={data.worth} />}
      {data.calibration.points.length > 0 && <CalibrationChart score={data.calibration.score} points={data.calibration.points} />}
      {data.trades.length > 1 && <TradeChart trades={data.trades} />}

      {data.positions.length > 0 && <Allocation positions={data.positions} />}

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {data.isOwn && <Stat label={t("netWorth")} value={`${formatTp(data.netWorth)} TP`} />}
        {data.isOwn && <Stat label={t("cash")} value={`${formatTp(data.cash)} TP`} testId="portfolio-cash" />}
        <Stat label={t("positionValue")} value={`${formatTp(data.positionValue)} TP`} />
        <Stat label={t("profit")} value={`${formatSignedTp(data.profit)} TP`} className={profitTone} testId="portfolio-profit" />
        {!data.isOwn && <Stat label={t("volume")} value={`${formatTp(data.volume, "compact")} TP`} />}
      </div>

      <div className="mt-6 flex gap-4 border-b border-line">
        {visible.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={cn("border-b-2 pb-2 text-sm", tab === item ? "border-action text-ink" : "border-transparent text-secondary")}
          >
            {labels[item]}
          </button>
        ))}
      </div>

      <div className="mt-4">
        {tab === "positions" && <Positions data={data} />}
        {tab === "trades" && <Trades data={data} />}
        {tab === "created" && <CardList markets={data.created} empty={t("noCreated")} signedIn={data.isOwn} />}
        {tab === "saved" && <CardList markets={data.saved} empty={t("noSavedMarkets")} signedIn />}
      </div>
    </div>
  );
}

function ProfileSocial({ data }: { data: PortfolioData }) {
  const router = useRouter();
  const toast = useToast();
  const [follows, setFollows] = useState(data.viewerFollows);
  const [followers, setFollowers] = useState(data.followers);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("10");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  async function toggle() {
    const next = !follows;
    await postJson(`/api/profile/${data.user.username}/follow`, { follow: next });
    setFollows(next);
    setFollowers((count) => count + (next ? 1 : -1));
  }
  async function send() {
    setPending(true);
    try {
      await postJson(`/api/profile/${data.user.username}/tip`, { amount: Number(amount), note });
      toast(`Sent ${amount} TP`);
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not send TP");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <p className="text-sm text-secondary" data-testid="follow-counts">
        <span className="num text-ink">{followers}</span> followers
        <span className="text-muted"> · </span>
        <span className="num text-ink">{data.following}</span> following
      </p>
      {!data.isOwn && (
        <>
          <button type="button" data-testid="follow-toggle" onClick={() => void toggle()} className={follows ? "btn h-8 border border-line bg-card px-3 text-xs" : "btn-primary h-8 px-3 text-xs"}>
            {follows ? "Following" : "Follow"}
          </button>
          <button type="button" data-testid="send-tp-open" onClick={() => setOpen(true)} className="btn h-8 border border-line bg-card px-3 text-xs text-ink">
            Send TP
          </button>
        </>
      )}
      {open && (
        <div className="fixed inset-0 z-[90] flex items-end justify-center p-4 sm:items-center">
          <button type="button" aria-label="Close send TP" className="absolute inset-0 scrim" onClick={() => setOpen(false)} />
          <div className="surface relative z-10 w-full max-w-sm p-4" data-testid="send-tp-modal">
            <h2 className="text-sm font-medium text-ink">Send TP to @{data.user.username}</h2>
            <input data-testid="send-tp-amount" value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" className="field num mt-3" />
            <input data-testid="send-tp-note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional note" className="field mt-2" />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary" data-testid="send-tp-submit" disabled={pending} onClick={() => void send()}>
                {pending ? "Sending" : "Send"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CalibrationChart({ score, points }: { score: number | null; points: { forecast: number; outcome: number }[] }) {
  return (
    <section className="surface mt-5 p-4" data-testid="calibration-chart">
      <h2 className="text-sm font-medium text-ink">Calibration</h2>
      <p className="mt-0.5 text-xs text-muted">Brier score {score === null ? "—" : score.toFixed(3)}. Lower is closer to the outcomes.</p>
      <ul className="mt-3 space-y-1.5">
        {points.slice(-8).map((point, index) => (
          <li key={index} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-xs">
            <span className={point.outcome ? "text-yes" : "text-no"}>{point.outcome ? "YES" : "NO"}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-pill">
              <span className="block h-full rounded-full bg-action" style={{ width: `${Math.max(2, point.forecast * 100)}%` }} />
            </span>
            <span className="num text-secondary">{Math.round(point.forecast * 100)}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TradeChart({ trades }: { trades: PortfolioData["trades"] }) {
  const points = [...trades].reverse();
  const width = 640;
  const height = 120;
  const max = Math.max(...points.map((trade) => trade.amount), 1);
  const d = points
    .map((trade, index) => {
      const x = (index / Math.max(1, points.length - 1)) * (width - 16) + 8;
      const y = height - 16 - (trade.amount / max) * (height - 28);
      return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <section className="surface mt-5 p-4" data-testid="trade-chart">
      <h2 className="text-sm font-medium text-ink">Trade size</h2>
      <p className="mt-0.5 text-xs text-muted">Each fill, oldest to newest.</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-2 h-[120px] w-full" role="img" aria-label="Trade size history">
        <path d={d} fill="none" stroke="var(--action)" strokeWidth="1.8" />
      </svg>
    </section>
  );
}

function WorthChart({ points }: { points: { t: number; worth: number }[] }) {
  const width = 640;
  const height = 180;
  const pad = { l: 44, r: 12, t: 16, b: 22 };
  const min = Math.min(...points.map((point) => point.worth));
  const max = Math.max(...points.map((point) => point.worth));
  const span = Math.max(1, max - min);
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t || t0 + 1;
  const xAt = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (width - pad.l - pad.r);
  const yAt = (worth: number) => pad.t + (1 - (worth - min) / span) * (height - pad.t - pad.b);
  const d = points.map((point, index) => `${index ? "L" : "M"}${xAt(point.t).toFixed(1)},${yAt(point.worth).toFixed(1)}`).join(" ");
  return (
    <section className="surface mt-5 p-4" data-testid="worth-chart">
      <h2 className="text-sm font-medium text-ink">Net worth</h2>
      <p className="mt-0.5 text-xs text-muted">Cash after each fill. The latest point includes open positions at liquidation value.</p>
      <svg viewBox={`0 0 ${width} ${height}`} className="mt-2 h-[180px] w-full" role="img" aria-label="Net worth history">
        <line x1={pad.l} x2={width - pad.r} y1={yAt(max)} y2={yAt(max)} stroke="var(--line)" />
        <line x1={pad.l} x2={width - pad.r} y1={yAt(min)} y2={yAt(min)} stroke="var(--line)" />
        <text x={pad.l - 8} y={yAt(max) + 4} textAnchor="end" fill="var(--muted)" fontSize="11">
          {Math.round(max)}
        </text>
        <text x={pad.l - 8} y={yAt(min) + 4} textAnchor="end" fill="var(--muted)" fontSize="11">
          {Math.round(min)}
        </text>
        <path d={d} fill="none" stroke="var(--action)" strokeWidth="1.8" />
      </svg>
    </section>
  );
}

function Allocation({ positions }: { positions: PortfolioData["positions"] }) {
  const rows = [...positions].sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.mark), 0) || 1;
  let cursor = 0;
  const stops = rows.slice(0, 6).map((row, index) => {
    const share = Math.max(0, row.mark) / total;
    const start = cursor;
    cursor += share;
    const tone = index % 2 === 0 ? "var(--action)" : "var(--yes)";
    return `${tone} ${start * 100}% ${cursor * 100}%`;
  });
  const best = [...positions].sort((a, b) => b.pnl - a.pnl)[0];
  const worst = [...positions].sort((a, b) => a.pnl - b.pnl)[0];
  return (
    <section className="surface mt-5 grid gap-4 p-4 sm:grid-cols-[148px_minmax(0,1fr)]" data-testid="allocation">
      <div
        className="mx-auto h-32 w-32 rounded-full"
        style={{ background: `conic-gradient(${stops.join(",") || "var(--line) 0 100%"})` }}
        role="img"
        aria-label="Position allocation"
      />
      <div className="min-w-0">
        <h2 className="text-sm font-medium text-ink">Allocation</h2>
        <ul className="mt-2 space-y-1.5 text-sm">
          {rows.slice(0, 4).map((row) => (
            <li key={`${row.slug}-${row.side}-${row.answerId}`} className="flex justify-between gap-3">
              <span className="min-w-0 truncate text-secondary">{row.question}</span>
              <span className={cn("num shrink-0", row.pnl >= 0 ? "text-yes" : "text-no")}>{formatSignedTp(row.pnl)}</span>
            </li>
          ))}
        </ul>
        {best && worst && (
          <p className="mt-3 text-sm text-muted [overflow-wrap:anywhere]">
            Best {best.question.slice(0, 48)} · Worst {worst.question.slice(0, 48)}
          </p>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value, className, testId }: { label: string; value: string; className?: string; testId?: string }) {
  return (
    <div className="surface px-4 py-3">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className={cn("num mt-1 text-lg font-medium", className)} data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

function downloadCsv(filename: string, rows: string[][]) {
  const body = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  const blob = new Blob([body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function Positions({ data }: { data: PortfolioData }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);
  const [filter, setFilter] = useState<"open" | "settled" | "all">("all");
  const [confirm, setConfirm] = useState<{ row: PortfolioData["positions"][number]; proceeds: number; impact: number } | null>(null);

  async function previewSell(row: PortfolioData["positions"][number]) {
    try {
      const quote = await postJson<{ proceeds: number; impact: number }>(`/api/markets/${row.slug}/quote`, {
        shares: row.shares,
        outcome: row.outcome ?? undefined,
        answerId: row.answerId || undefined,
      });
      setConfirm({ row, proceeds: quote.proceeds, impact: quote.impact });
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not quote the sale");
    }
  }

  async function sell(row: PortfolioData["positions"][number]) {
    setPending(`${row.slug}-${row.side}`);
    try {
      const result = await postJson<{ amount: number }>(`/api/markets/${row.slug}/sell`, {
        shares: row.shares,
        outcome: row.outcome ?? undefined,
        answerId: row.answerId || undefined,
      });
      toast(`Sold for ${formatTp(result.amount)} TP`);
      setConfirm(null);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Sale failed");
    } finally {
      setPending(null);
    }
  }

  function exportBook() {
    const header = ["kind", "question", "side", "shares", "amount", "pnl", "when"];
    const positions = [...data.positions, ...data.settled].map((row) => [
      row.resolved ? "settled" : "open",
      row.question,
      row.side,
      String(row.shares),
      String(row.mark),
      String(row.pnl),
      "",
    ]);
    const trades = data.trades.map((trade) => [
      "trade",
      trade.question,
      `${trade.side} ${trade.outcome}`,
      String(trade.shares),
      String(trade.amount),
      "",
      trade.createdAt,
    ]);
    downloadCsv("triggerpoint-book.csv", [header, ...positions, ...trades]);
  }

  const showOpen = filter !== "settled";
  const showSettled = filter !== "open";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-lg bg-pill p-0.5 text-sm" role="group" aria-label="Position filter">
          {(
            [
              ["all", "All"],
              ["open", "Open"],
              ["settled", "Settled"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`positions-${id}`}
              onClick={() => setFilter(id)}
              className={cn("rounded-md px-2.5 py-1", filter === id ? "bg-card text-ink shadow-card" : "text-secondary")}
            >
              {label}
            </button>
          ))}
        </div>
        {data.isOwn && (
          <button type="button" onClick={exportBook} className="text-sm text-secondary hover:text-ink" data-testid="export-csv">
            Export CSV
          </button>
        )}
      </div>
      {showOpen && data.positions.length === 0 ? (
        <p className="text-sm text-secondary">No open positions. Browse the feed and take a side.</p>
      ) : (
        <div className="surface max-w-full overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Market</th>
                <th className="px-3 py-3 font-medium">Side</th>
                <th className="px-3 py-3 font-medium">Shares</th>
                <th className="px-3 py-3 font-medium">Mark</th>
                <th className="px-3 py-3 font-medium">P&L</th>
                {data.isOwn && <th className="px-4 py-3 font-medium" />}
              </tr>
            </thead>
            <tbody>
              {data.positions.map((row) => (
                <tr key={`${row.slug}-${row.side}`} className="border-t border-line">
                  <td className="px-4 py-3">
                    <Link href={`/market/${row.slug}`} className="font-medium hover:underline">
                      {row.question}
                    </Link>
                    <div className="text-xs text-muted">{row.topic}</div>
                  </td>
                  <td className="px-3 py-3">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", row.side === "NO" ? "bg-noTint text-no" : "bg-yesTint text-yes")}>
                      {row.side}
                    </span>
                  </td>
                  <td className="num px-3 py-3">{formatShares(row.shares)}</td>
                  <td className="num px-3 py-3">{formatTp(row.mark)}</td>
                  <td className={cn("num px-3 py-3", row.pnl >= 0 ? "text-yes" : "text-no")}>{formatSignedTp(row.pnl)}</td>
                  {data.isOwn && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        data-testid={`quick-sell-${row.slug}`}
                        disabled={pending === `${row.slug}-${row.side}`}
                        onClick={() => void previewSell(row)}
                        className="btn h-8 border border-line bg-card px-3 text-xs hover:bg-pill"
                      >
                        Sell
                      </button>
                      {confirm?.row.slug === row.slug && confirm.row.side === row.side && (
                        <div className="mt-2 text-right text-xs text-secondary" data-testid="sell-confirm">
                          <p>Payout {formatTp(confirm.proceeds)} TP · price impact {confirm.impact > 0 ? "+" : ""}{confirm.impact} pts</p>
                          <button type="button" className="mt-1 text-ink underline" onClick={() => void sell(row)} disabled={pending === `${row.slug}-${row.side}`}>
                            Confirm close
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {showSettled && data.settled.length > 0 && (
        <div>
          <h2 className="text-sm font-medium text-ink">Settled</h2>
          <ul className="mt-2 divide-y divide-line">
            {data.settled.map((row) => (
              <li key={`${row.slug}-${row.side}-${row.pnl}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                <Link href={`/market/${row.slug}`} className="min-w-0 truncate hover:underline">
                  {row.question}
                </Link>
                <span className={cn("num shrink-0", row.pnl >= 0 ? "text-yes" : "text-no")}>{formatSignedTp(row.pnl)} TP</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Trades({ data }: { data: PortfolioData }) {
  if (data.trades.length === 0) return <p className="text-sm text-secondary">No trades yet.</p>;
  return (
    <ul className="surface divide-y divide-line">
      {data.trades.map((trade) => (
        <li key={trade.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
          <div className="min-w-0">
            <Link href={`/market/${trade.slug}`} className="font-medium hover:underline">
              {trade.side === "BUY" ? "Bought" : "Sold"} {trade.outcome}
            </Link>
            <div className="truncate text-xs text-muted">{trade.question}</div>
          </div>
          <div className="num text-right">
            <div>{formatTp(trade.amount)} TP</div>
            <div className="text-xs text-secondary">
              {formatPercent(trade.probBefore, 0)} → {formatPercent(trade.probAfter, 0)}
            </div>
            <div className="text-xs text-muted">{formatDateTime(trade.createdAt)}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function CardList({
  markets,
  empty,
  signedIn,
}: {
  markets: PortfolioData["created"];
  empty: string;
  signedIn: boolean;
}) {
  if (markets.length === 0) return <p className="text-sm text-secondary">{empty}</p>;
  return (
    <div className="space-y-3">
      {markets.map((market) => (
        <div key={market.slug}>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{market.resolution ? "Settled" : "Open"}</p>
          <MarketCard market={market} signedIn={signedIn} />
        </div>
      ))}
    </div>
  );
}
