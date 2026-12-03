import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { apiError } from "@/lib/http";
import { toPublicMarket } from "@/lib/public-api";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export async function GET(request: Request) {
  try {
  rateLimit(clientKey(request, "v0-markets"), 60);
  const url = new URL(request.url);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 20)));
  const markets = await prisma.market.findMany({
    orderBy: { volume: "desc" },
    take: limit,
    include: { answers: { orderBy: { sortIndex: "asc" } } },
  });
  return NextResponse.json(markets.map((market) => toPublicMarket(market)));
  } catch (error) {
    return apiError(error);
  }
}
