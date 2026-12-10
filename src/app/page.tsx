import Link from "next/link";
import { EmptyResults } from "@/components/command-bar";
import { FeedHeader, type FeedQuery } from "@/components/feed-header";
import { FeedRail } from "@/components/feed-rail";
import { MarketCard } from "@/components/market-card";
import { getCurrentUser } from "@/lib/auth";
import { cn } from "@/lib/format";
import { listRecentSearches, listSavedSearches } from "@/lib/market-service";
import { getHomeRail, queryFeed } from "@/lib/queries";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const single = one(value);
    if (single) raw.set(key, single);
  }
  const query: FeedQuery = {
    q: raw.get("q") ?? "",
    topic: raw.get("topic") ?? "",
    topics: raw.get("topics") ?? "",
    sort: raw.get("sort") || "trending",
    type: raw.get("type") ?? "",
    types: raw.get("types") ?? "",
    fy: raw.get("fy") === "1" ? "1" : "0",
    saved: raw.get("saved") === "1" ? "1" : "0",
    status: raw.get("status") ?? "",
    closing: raw.get("closing") ?? "",
    closeBefore: raw.get("closeBefore") ?? "",
    pmin: raw.get("pmin") ?? "",
    pmax: raw.get("pmax") ?? "",
    vmin: raw.get("vmin") ?? "",
    lmin: raw.get("lmin") ?? "",
    creator: raw.get("creator") ?? "",
    mine: raw.get("mine") ?? "",
    view: raw.get("view") || "list",
  };
  const more = Math.min(48, Math.max(8, Number(raw.get("more")) || 8));
  const user = await getCurrentUser();
  const [feed, rail, saved, recent] = await Promise.all([
    queryFeed({ params: raw, userId: user?.id, sort: query.sort, fy: query.fy, saved: query.saved }),
    getHomeRail(),
    user ? listSavedSearches(user.id) : Promise.resolve([]),
    user ? listRecentSearches(user.id) : Promise.resolve([]),
  ]);
  const shown = feed.items.slice(0, more);
  const next = new URLSearchParams(raw);
  next.set("more", String(more + 8));
  const bonusAvailable = !user?.lastBonusAt || user.lastBonusAt < new Date(new Date().setUTCHours(0, 0, 0, 0));
  const compact = query.view === "compact" || (query.view === "list" && user?.feedDensity === "compact");

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 lg:px-8">
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start xl:gap-8">
        <div>
          <FeedHeader query={query} signedIn={Boolean(user)} density={compact ? "compact" : "comfortable"} resultCount={feed.total} savedSearches={saved} recentSearches={recent} />
          <div className={cn("mt-4", query.view === "grid" ? "grid gap-3 sm:grid-cols-2" : "space-y-3")} data-density={compact ? "compact" : "comfortable"}>
            {shown.length === 0 ? <EmptyResults tips={feed.loosened} /> : shown.map((market) => <MarketCard key={market.slug} market={market} signedIn={Boolean(user)} />)}
          </div>
          {feed.total > shown.length && (
            <div className="mt-4 text-center">
              <Link href={`/?${next.toString()}`} className="btn border border-line bg-card text-ink hover:bg-pill" data-testid="load-more">
                Load more
              </Link>
            </div>
          )}
        </div>
        <aside className="mt-6 hidden xl:block">
          <div className="sticky top-6">
            <FeedRail
              movers={rail.movers}
              trades={rail.trades}
              signedIn={Boolean(user)}
              bonusAvailable={bonusAvailable}
              streak={user?.streak ?? 0}
              tradedToday={user?.lastStreakOn === new Date().toISOString().slice(0, 10)}
              claimedToday={user?.questClaimedOn === new Date().toISOString().slice(0, 10)}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
