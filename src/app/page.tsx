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

  const topicCounts = new Map<string, { id: string; label: string; count: number }>();
  for (const market of feed.items) {
    const row = topicCounts.get(market.topic) || { id: market.topic.toLowerCase(), label: market.topic, count: 0 };
    row.count += 1;
    topicCounts.set(market.topic, row);
  }
  const topics = [...topicCounts.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  const closing = [...feed.items].filter((market) => !market.resolution).sort((a, b) => +new Date(a.closeAt) - +new Date(b.closeAt)).slice(0, 5);
  const fresh = [...feed.items].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 5);
  const leaderTotals = new Map<string, { name: string; amount: number }>();
  for (const trade of rail.trades) {
    const row = leaderTotals.get(trade.username) || { name: trade.name, amount: 0 };
    row.amount += trade.amount;
    leaderTotals.set(trade.username, row);
  }
  const leaders = [...leaderTotals.values()].sort((a, b) => b.amount - a.amount).slice(0, 5);
  return (
    <div className="lg:grid lg:grid-cols-10">
    <div className="px-3 py-6 lg:col-span-7 lg:px-4">
      <FeedHeader query={query} signedIn={Boolean(user)} density={compact ? "compact" : "comfortable"} resultCount={feed.total} savedSearches={saved} recentSearches={recent} />
      <div className={cn("mt-4 grid grid-cols-1 items-stretch gap-3 lg:grid-cols-2", compact && "lg:grid-cols-1")} data-density={compact ? "compact" : "comfortable"}>
        {shown.length === 0 ? <div className="lg:col-span-2"><EmptyResults tips={feed.loosened} /></div> : shown.map((market) => <MarketCard key={market.slug} market={market} signedIn={Boolean(user)} />)}
      </div>
      {feed.total > shown.length && (
        <div className="mt-4 text-center">
          <Link href={`/?${next.toString()}`} className="btn border border-line bg-card text-ink hover:bg-pill" data-testid="load-more">
            Load more
          </Link>
        </div>
      )}
      </div>
      <aside className="mt-6 border-line bg-canvas lg:sticky lg:top-0 lg:col-span-3 lg:mt-0 lg:h-screen lg:overflow-y-auto lg:border-l lg:p-4">
        <FeedRail
          movers={rail.movers}
          trades={rail.trades}
          signedIn={Boolean(user)}
          bonusAvailable={bonusAvailable}
          streak={user?.streak ?? 0}
          tradedToday={user?.lastStreakOn === new Date().toISOString().slice(0, 10)}
          claimedToday={user?.questClaimedOn === new Date().toISOString().slice(0, 10)}
          topics={topics}
          closing={closing}
          fresh={fresh}
          leaders={leaders}
        />
      </aside>
    </div>
  );
}
