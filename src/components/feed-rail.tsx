"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Avatar } from "./avatar";
import { useToast } from "./shell";
import { postJson } from "@/lib/client";
import { useI18n } from "./lang";
import { topicCopyKey } from "@/lib/i18n";
import { cn, formatPercent, formatTp } from "@/lib/format";
import type { MarketCard, RailTrade } from "@/lib/types";

export function FeedRail({
  movers,
  trades,
  signedIn,
  bonusAvailable,
  streak = 0,
  tradedToday = false,
  claimedToday = false,
  topics = [],
  closing = [],
  fresh = [],
  leaders = [],
}: {
  movers: MarketCard[];
  trades: RailTrade[];
  signedIn: boolean;
  bonusAvailable: boolean;
  streak?: number;
  tradedToday?: boolean;
  claimedToday?: boolean;
  topics?: { id: string; label: string; count: number }[];
  closing?: MarketCard[];
  fresh?: MarketCard[];
  leaders?: { name: string; amount: number }[];
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-4">
      <DailyBonus signedIn={signedIn} available={bonusAvailable} />
      <QuestPanel signedIn={signedIn} streak={streak} tradedToday={tradedToday} claimedToday={claimedToday} />
      <RailList title={t("trendingTopics")} empty={t("noTopicsYet")}>
        {topics.map((topic) => (
          <li key={topic.id}>
            <Link href={`/?topic=${topic.id}&fy=0`} className="flex items-center justify-between text-sm hover:underline">
              <span>{t(topicCopyKey(topic.id))}</span>
              <span className="num text-xs text-secondary">{topic.count}</span>
            </Link>
          </li>
        ))}
      </RailList>
      <RailList title={t("closingSoon")} empty={t("noClosing")}>
        {closing.map((market) => (
          <li key={market.slug}>
            <Link href={`/market/${market.slug}`} className="block text-sm leading-snug hover:underline">{market.question}</Link>
          </li>
        ))}
      </RailList>
      <RailList title={t("newMarkets")} empty={t("noNewMarkets")}>
        {fresh.map((market) => (
          <li key={market.slug}>
            <Link href={`/market/${market.slug}`} className="block text-sm leading-snug hover:underline">{market.question}</Link>
          </li>
        ))}
      </RailList>
      <RailList title={t("topTraders")} empty={t("noLeaders")}>
        {leaders.map((leader) => (
          <li key={leader.name} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate">{leader.name}</span>
            <span className="num shrink-0 text-xs text-secondary">{formatTp(leader.amount)} TP</span>
          </li>
        ))}
      </RailList>
      <section className="surface p-4">
        <h2 className="text-sm font-medium text-ink">{t("marketMovers")}</h2>
        <p className="mt-0.5 text-xs text-muted">{t("moversBody")}</p>
        <ul className="mt-3 space-y-3">
          {movers.length === 0 && <li className="text-sm text-secondary">{t("noMoves")}</li>}
          {movers.map((market) => (
            <li key={market.slug}>
              <Link href={`/market/${market.slug}`} className="block text-sm leading-snug hover:underline">
                {market.question}
              </Link>
              <div className="mt-1 flex items-center justify-between text-xs">
                <span className="num text-secondary">{formatPercent(market.probability)}</span>
                <span className={cn("num font-medium", (market.change24h ?? 0) >= 0 ? "text-yes" : "text-no")}>
                  {(market.change24h ?? 0) >= 0 ? "+" : ""}
                  {Math.round((market.change24h ?? 0) * 100)}%
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="surface p-4">
        <h2 className="text-sm font-medium text-ink">{t("recentTrades")}</h2>
        <ul className="mt-3 space-y-3">
          {trades.length === 0 && <li className="text-sm text-secondary">{t("noTradesYet")}</li>}
          {trades.map((trade) => (
            <li key={trade.id} className="flex items-start gap-2">
              <Avatar name={trade.name} color={trade.avatarColor} size={22} />
              <div className="min-w-0 text-xs leading-relaxed">
                <Link href={`/profile/${trade.username}`} className="font-medium text-ink hover:underline">
                  {trade.name}
                </Link>{" "}
                <span className="text-secondary">
                  {trade.side === "BUY" ? t("bought") : t("sold")} {trade.outcome}
                </span>
                <Link href={`/market/${trade.slug}`} className="mt-0.5 block truncate text-muted hover:text-ink">
                  {trade.question}
                </Link>
                <span className="num text-secondary">{formatTp(trade.amount)} TP</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function QuestPanel({
  signedIn,
  streak,
  tradedToday,
  claimedToday,
}: {
  signedIn: boolean;
  streak: number;
  tradedToday: boolean;
  claimedToday: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [claimed, setClaimed] = useState(claimedToday);
  async function claim() {
    if (!signedIn) {
      router.push("/signin?next=/");
      return;
    }
    setPending(true);
    try {
      const result = await postJson<{ message: string; awarded: boolean }>("/api/quests", {});
      if (result.awarded) setClaimed(true);
      toast(result.message);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not claim");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="surface p-4" data-testid="quest-panel">
      <h2 className="text-sm font-medium text-ink">{t("streak")}</h2>
      <p className="mt-1 text-xs leading-relaxed text-secondary">
        <span className="num text-ink">{streak}</span> {streak === 1 ? t("streakOne") : t("streakDays")}
        {tradedToday ? ` ${t("tradedToday")}` : ` ${t("streakAlive")}`}
      </p>
      <button type="button" data-testid="quest-claim" disabled={pending || claimed || !tradedToday} onClick={() => void claim()} className="btn-primary mt-3 h-9 w-full text-xs">
        {claimed ? t("bonusClaimed") : pending ? t("adding") : t("claim5")}
      </button>
    </section>
  );
}

function RailList({ title, empty, children }: { title: string; empty: string; children?: ReactNode }) {
  const items = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  return (
    <section className="surface p-4">
      <h2 className="text-sm font-medium text-ink">{title}</h2>
      <ul className="mt-3 space-y-3">
        {items.length === 0 ? <li className="text-sm text-secondary">{empty}</li> : children}
      </ul>
    </section>
  );
}

function DailyBonus({ signedIn, available }: { signedIn: boolean; available: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [claimed, setClaimed] = useState(!available);

  async function claim() {
    if (!signedIn) {
      router.push("/signin?next=/");
      return;
    }
    setPending(true);
    try {
      const result = await postJson<{ awarded: boolean; message: string }>("/api/bonus");
      setClaimed(true);
      toast(result.message);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Bonus failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="surface feature p-4" data-testid="daily-bonus-card">
      <h2 className="kicker text-sm font-medium text-ink">
        <span className="index">01 / </span>{t("dailyBonus")}
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-secondary">{t("dailyBonusBody")}</p>
      <button
        type="button"
        data-testid="daily-bonus"
        disabled={pending || (signedIn && claimed)}
        onClick={() => void claim()}
        className="btn-primary mt-3 h-9 w-full text-xs"
      >
        {signedIn && claimed ? t("claimedToday") : pending ? t("adding") : t("claim50")}
      </button>
    </section>
  );
}
