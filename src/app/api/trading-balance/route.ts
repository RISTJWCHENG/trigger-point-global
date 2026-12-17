import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { TradeError } from "@/lib/errors";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    return NextResponse.json({ trading: 0, wallet: user.balance });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    throw new TradeError("Fast balance is funded on the replica. This desk still trades from your wallet.");
  } catch (error) {
    return apiError(error);
  }
}
