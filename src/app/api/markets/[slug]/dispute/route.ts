import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { fileDispute } from "@/lib/market-service";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    rateLimit(clientKey(request, `dispute:${user.id}`), 8);
    const { slug } = await context.params;
    const body = (await request.json()) as { body?: string };
    return NextResponse.json(await fileDispute(user.id, slug, body.body ?? ""));
  } catch (error) {
    return apiError(error);
  }
}
