import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { TradeError } from "@/lib/errors";
import { apiError } from "@/lib/http";
import { createMarket } from "@/lib/market-service";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new TradeError("Sign in required", 401);
    const body = (await request.json()) as {
      question?: string;
      description?: string;
      type?: "BINARY" | "MULTIPLE" | "POLL" | "NUMERIC" | "INDEPENDENT" | "SCALAR";
      topic?: string;
      closeAt?: string;
      ante?: number;
      probability?: number;
      answers?: { text?: string; probability?: number }[];
      scalar?: { low?: number; high?: number; estimate?: number; unit?: string; label?: string };
      creatorBlocked?: boolean;
      allowDuplicate?: boolean;
    };
    const kind = body.type;
    const result = await createMarket({
      creatorId: user.id,
      question: body.question ?? "",
      description: body.description ?? "",
      type:
        kind === "MULTIPLE" || kind === "POLL" || kind === "NUMERIC" || kind === "INDEPENDENT" || kind === "SCALAR"
          ? kind
          : "BINARY",
      topic: body.topic ?? "",
      closeAt: new Date(body.closeAt ?? ""),
      ante: Number(body.ante),
      probability: body.probability,
      answers: (body.answers ?? []).map((answer) => ({ text: answer.text ?? "", probability: answer.probability })),
      scalar: body.scalar
        ? {
            low: Number(body.scalar.low),
            high: Number(body.scalar.high),
            estimate: Number(body.scalar.estimate),
            unit: body.scalar.unit,
            label: body.scalar.label,
          }
        : undefined,
      creatorBlocked: Boolean(body.creatorBlocked),
      allowDuplicate: Boolean(body.allowDuplicate),
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
