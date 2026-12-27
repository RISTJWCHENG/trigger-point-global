import { NextResponse } from "next/server";
import { apiError } from "@/lib/http";
import { getMarketPreview } from "@/lib/queries";

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    const market = await getMarketPreview(slug);
    if (!market) return NextResponse.json({ error: "Market not found", code: "not_found" }, { status: 404 });
    return NextResponse.json(market);
  } catch (error) {
    return apiError(error);
  }
}
