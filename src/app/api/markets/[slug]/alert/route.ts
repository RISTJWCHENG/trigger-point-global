import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { createPriceAlert } from "@/lib/market-service";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    rateLimit(clientKey(request, `alert:${user.id}`), 20);
    const { slug } = await context.params;
    const body = (await request.json()) as { threshold?: number; direction?: "above" | "below" };
    const result = await createPriceAlert(user.id, slug, Number(body.threshold), body.direction === "below" ? "below" : "above");
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
