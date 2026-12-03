import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { reportMarket } from "@/lib/market-service";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    rateLimit(clientKey(request, `report:${user.id}`), 10);
    const { slug } = await context.params;
    const body = (await request.json()) as { reason?: string; note?: string };
    const result = await reportMarket(user.id, slug, body.reason ?? "", body.note ?? "");
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
