import { HomeEditorial } from "@/components/home-editorial";
import type { FeedQuery } from "@/components/feed-header";
import { getCurrentUser } from "@/lib/auth";
import { getFeed, getHomeRail } from "@/lib/queries";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query: FeedQuery = {
    q: one(params.q),
    topic: one(params.topic) || "all",
    sort: one(params.sort) || "trending",
    type: one(params.type) || "all",
    fy: one(params.fy) === "1" ? "1" : "0",
    saved: one(params.saved) === "1" ? "1" : "0",
  };
  const user = await getCurrentUser();
  const [markets, rail] = await Promise.all([getFeed({ ...query, userId: user?.id }), getHomeRail()]);
  const today = new Date().toISOString().slice(0, 10);
  const bonusAvailable = !user?.lastBonusAt || user.lastBonusAt < new Date(new Date().setUTCHours(0, 0, 0, 0));

  return (
    <HomeEditorial
      markets={markets}
      query={query}
      signedIn={Boolean(user)}
      movers={rail.movers}
      trades={rail.trades}
      bonusAvailable={bonusAvailable}
      streak={user?.streak ?? 0}
      tradedToday={user?.lastStreakOn === today}
      claimedToday={user?.questClaimedOn === today}
    />
  );
}
