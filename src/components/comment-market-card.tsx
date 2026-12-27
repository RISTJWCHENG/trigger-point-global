"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar } from "./avatar";
import { formatClose, formatPercent, formatTp } from "@/lib/format";
import { sparkPath } from "@/lib/sparkline";
import { formatScalarMeasure } from "@/lib/scalar";
import type { MarketCard } from "@/lib/types";

const cache = new Map<string, MarketCard | null>();

export function CommentMarketCard({ slug, fallback }: { slug: string; fallback: string }) {
  const [market, setMarket] = useState<MarketCard | null | undefined>(() => cache.get(slug));

  useEffect(() => {
    if (cache.has(slug)) {
      setMarket(cache.get(slug) ?? null);
      return;
    }
    let stop = false;
    void fetch(`/api/markets/${slug}/preview`)
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as MarketCard;
      })
      .then((row) => {
        cache.set(slug, row);
        if (!stop) setMarket(row);
      })
      .catch(() => {
        cache.set(slug, null);
        if (!stop) setMarket(null);
      });
    return () => {
      stop = true;
    };
  }, [slug]);

  if (market === undefined) {
    return (
      <Link href={`/market/${slug}`} className="comment-embed mt-2 block rounded-lg px-3 py-2 text-sm text-ink" data-testid="comment-market-chip">
        {fallback}
      </Link>
    );
  }
  if (!market) {
    return (
      <Link href={`/market/${slug}`} className="comment-embed mt-2 inline-flex max-w-full items-center rounded-lg px-2.5 py-1.5 text-sm text-ink" data-testid="comment-market-chip">
        <span className="truncate">{fallback}</span>
      </Link>
    );
  }

  const resolved = Boolean(market.resolution);
  const headline =
    market.type === "SCALAR" && market.scalar
      ? formatScalarMeasure(market.scalar.estimate, market.scalar.unit)
      : formatPercent(market.probability);
  const series = market.spark.length >= 2 ? market.spark : [market.probability, market.probability];

  return (
    <Link
      href={`/market/${market.slug}`}
      className="comment-embed mt-2 block rounded-lg px-3 py-2.5 text-ink"
      data-testid="comment-market-chip"
    >
      <div className="flex items-center gap-2 text-[12px] text-muted">
        <Avatar name={market.creator.name} color={market.creator.avatarColor} size={16} />
        <span className="truncate">{market.creator.name}</span>
      </div>
      <div className="mt-1.5 flex items-start justify-between gap-3">
        <p className="min-w-0 text-[14px] font-medium leading-5 text-ink">{market.question}</p>
        <span className="shrink-0 rounded-md bg-pill px-1.5 py-0.5 text-[12px] font-medium text-ink">
          {resolved ? market.resolution : headline}
        </span>
      </div>
      {market.type === "BINARY" || market.type === "SCALAR" ? (
        <svg viewBox="0 0 320 140" className="mt-1.5 h-10 w-full" preserveAspectRatio="none" aria-hidden>
          <path d={sparkPath(series)} fill="none" stroke="var(--spark)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : (
        <div className="mt-2 h-1.5 overflow-hidden rounded-sm bg-[var(--bar-track)]">
          <div className="h-full bg-action" style={{ width: `${Math.round(Math.min(1, Math.max(0, market.probability)) * 100)}%` }} />
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted">
        <span className="num">{formatTp(market.volume)} TP</span>
        <span className="num">{market.traders} traders</span>
        <span>{formatClose(market.closeAt)}</span>
      </div>
    </Link>
  );
}
