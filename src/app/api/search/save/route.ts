import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { listSavedSearches, saveSearch } from "@/lib/market-service";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    const rows = await listSavedSearches(user.id);
    return NextResponse.json({ searches: rows.map((row) => ({ id: row.id, label: row.label, query: row.query })) });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    const body = (await request.json()) as { label?: string; query?: string };
    return NextResponse.json(await saveSearch(user.id, body.label ?? "", body.query ?? ""));
  } catch (error) {
    return apiError(error);
  }
}
