import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { apiError } from "@/lib/http";
import { toPublicMarket } from "@/lib/public-api";
import { guardPublicRead } from "@/lib/public-read";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
  await guardPublicRead(request, "v0-market");
  const { slug } = await context.params;
  const market = await prisma.market.findUnique({
    where: { slug },
    include: {
      answers: { orderBy: { sortIndex: "asc" } },
      trades: { orderBy: { createdAt: "desc" }, take: 20, include: { user: { select: { username: true } } } },
    },
  });
  if (!market) return NextResponse.json({ error: "Market not found", code: "not_found" }, { status: 404 });
  return NextResponse.json(toPublicMarket(market, true));
  } catch (error) {
    return apiError(error);
  }
}
