import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { updateSettings } from "@/lib/market-service";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    const body = (await request.json()) as {
      name?: string;
      bio?: string;
      avatarColor?: string;
      notifyTrades?: boolean;
      notifyMoves?: boolean;
      notifyResolutions?: boolean;
      notifySocial?: boolean;
      feedDensity?: string;
      lang?: string;
      theme?: string;
    };
    return NextResponse.json(await updateSettings(user.id, body));
  } catch (error) {
    return apiError(error);
  }
}
