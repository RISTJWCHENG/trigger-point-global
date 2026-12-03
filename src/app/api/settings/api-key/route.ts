import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { revokeApiKey, rotateApiKey } from "@/lib/market-service";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    const body = (await request.json()) as { action?: string };
    if (body.action === "revoke") return NextResponse.json(await revokeApiKey(user.id));
    if (body.action === "rotate") return NextResponse.json(await rotateApiKey(user.id));
    throw new TradeError("Choose rotate or revoke");
  } catch (error) {
    return apiError(error);
  }
}
