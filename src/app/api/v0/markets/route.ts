import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { apiError } from "@/lib/http";
import { toPublicMarket } from "@/lib/public-api";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { filtersFromParams, marketMatches, type SearchableMarket } from "@/lib/search-query";

export async function GET(request: Request) {
  try {
  rateLimit(clientKey(request, "v0-markets"), 60);
  const url = new URL(request.url);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 20)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
  const filters = filtersFromParams(url.searchParams);
  const markets = await prisma.market.findMany({
    orderBy: { volume: "desc" },
    include: { answers: { orderBy: { sortIndex: "asc" } }, creator: { select: { username: true, name: true } } },
  });
  const matched = markets.filter((market) => {
    const searchable: SearchableMarket = {
      id: market.id,
      topic: market.topic,
      type: market.type,
      probability: market.probability,
      volume: market.volume,
      liquidity: market.liquidity,
      closeAt: market.closeAt.getTime(),
      resolution: market.resolution,
      creatorUsername: market.creator.username,
      creatorId: market.creatorId,
      haystack: `${market.question} ${market.description} ${market.creator.username}`.toLowerCase(),
    };
    return marketMatches(searchable, filters, { saved: new Set(), positions: new Set(), created: new Set(), followedTopics: new Set() });
  });
  return NextResponse.json({
    markets: matched.slice(offset, offset + limit).map((market) => toPublicMarket(market)),
    total: matched.length,
  });
  } catch (error) {
    return apiError(error);
  }
}
