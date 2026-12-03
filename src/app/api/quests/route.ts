import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { claimQuest } from "@/lib/market-service";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    rateLimit(clientKey(request, `quest:${user.id}`), 10);
    const result = await claimQuest(user.id);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
