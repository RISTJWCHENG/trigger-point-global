"use client";

import Link from "next/link";
import { FeedHeader, type FeedQuery } from "./feed-header";
import { FeedRail } from "./feed-rail";
import { MarketCard } from "./market-card";
import { useI18n } from "./lang";
import { TOPICS } from "@/lib/constants";
import { formatPercent } from "@/lib/format";
import type { MarketCard as Card, RailTrade } from "@/lib/types";

export function HomeEditorial({
  markets,
  query,
  signedIn,
  movers,
  trades,
  bonusAvailable,
  streak,
  tradedToday,
  claimedToday,
}: {
  markets: Card[];
  query: FeedQuery;
  signedIn: boolean;
  movers: Card[];
  trades: RailTrade[];
  bonusAvailable: boolean;
  streak: number;
  tradedToday: boolean;
  claimedToday: boolean;
}) {
  const { t } = useI18n();
  const filtered = query.q || query.topic !== "all" || query.type !== "all" || query.saved === "1" || query.fy === "1" || query.sort !== "trending";
  const open = markets.filter((market) => !market.resolution);
  const featured = [...open].sort((a, b) => b.volume - a.volume)[0] ?? markets[0];
  const rest = markets.filter((market) => market.slug !== featured?.slug);
  const closing = [...open].sort((a, b) => +new Date(a.closeAt) - +new Date(b.closeAt)).slice(0, 8);
  const newest = [...markets].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 8);

  return (
    <div>
      <div className="mx-auto max-w-[1240px] px-4 pt-8 lg:px-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t("markets")}</p>
        <h1 className="font-display mt-2 max-w-3xl text-4xl leading-[1.05] text-ink sm:text-5xl">{t("dek")}</h1>
      </div>

      {!filtered && featured && (
        <section className="hero-mesh relative mt-8 border-y border-line" data-testid="featured-market">
          <div className="relative mx-auto grid max-w-[1240px] gap-8 px-4 py-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.7fr)] lg:px-8 lg:py-14">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                {t("featured")} · {featured.topic}
              </p>
              <Link href={`/market/${featured.slug}`} className="font-display mt-3 block max-w-3xl text-3xl leading-tight text-ink hover:underline sm:text-4xl">
                {featured.question}
              </Link>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-secondary">
                {featured.creator.name} · {featured.traders} traders · {t("chance")}
              </p>
            </div>
            <div className="flex items-end justify-between gap-4 lg:flex-col lg:items-end">
              <div className="num text-6xl leading-none tracking-tight text-ink sm:text-7xl">{formatPercent(featured.probability, 1)}</div>
              <Spark values={featured.spark} />
            </div>
          </div>
        </section>
      )}

      <div className="mx-auto max-w-[1240px] px-4 py-8 lg:px-8">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <FeedHeader query={query} signedIn={signedIn} />
          </div>
          <FeedRail
            movers={movers}
            trades={trades.slice(0, 3)}
            signedIn={signedIn}
            bonusAvailable={bonusAvailable}
            streak={streak}
            tradedToday={tradedToday}
            claimedToday={claimedToday}
          />
        </div>

        {markets.length === 0 ? (
          <div className="surface mt-8 px-4 py-16 text-center text-sm text-secondary">No markets match those filters.</div>
        ) : filtered ? (
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {markets.map((market) => (
              <MarketCard key={market.slug} market={market} signedIn={signedIn} />
            ))}
          </div>
        ) : (
          <>
            <div className="mt-10 grid gap-4 md:grid-cols-6">
              {rest.slice(0, 5).map((market, index) => (
                <div key={market.slug} className={index === 0 ? "md:col-span-4" : index < 3 ? "md:col-span-2" : "md:col-span-3"}>
                  <MarketCard market={market} signedIn={signedIn} />
                </div>
              ))}
            </div>
            <Rail title={t("closing")} markets={closing} signedIn={signedIn} />
            <Rail title={t("newest")} markets={newest} signedIn={signedIn} />
            <div className="mt-12 border-t border-line pt-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t("topicsStrip")}</p>
              <div className="mt-3 flex gap-6 overflow-x-auto no-scrollbar text-sm">
                {TOPICS.filter((topic) => topic.id !== "all").map((topic) => (
                  <Link key={topic.id} href={`/topics/${topic.id}`} className="shrink-0 text-ink hover:underline">
                    {topic.label}
                  </Link>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Rail({ title, markets, signedIn }: { title: string; markets: Card[]; signedIn: boolean }) {
  if (!markets.length) return null;
  return (
    <section className="mt-12">
      <h2 className="font-display text-2xl text-ink">{title}</h2>
      <div className="mt-4 flex gap-4 overflow-x-auto no-scrollbar pb-2">
        {markets.map((market) => (
          <div key={`${title}-${market.slug}`} className="w-[280px] shrink-0">
            <MarketCard market={market} signedIn={signedIn} />
          </div>
        ))}
      </div>
    </section>
  );
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.02, max - min);
  const d = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 160;
      const y = 48 - ((value - min) / span) * 40 - 4;
      return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width="160" height="48" viewBox="0 0 160 48" aria-hidden className="text-action">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" className="arc-draw" />
    </svg>
  );
}
