import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { placeBet } from "@/lib/market-service";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    rateLimit(clientKey(request, `bet:${user.id}`), 30);
    const { slug } = await context.params;
    const body = (await request.json()) as { amount?: number; outcome?: "YES" | "NO"; answerId?: string };
    const result = await placeBet(user.id, slug, {
      amount: Number(body.amount),
      outcome: body.outcome,
      answerId: body.answerId,
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
