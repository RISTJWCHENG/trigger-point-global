import { ImageResponse } from "next/og";
import { prisma } from "@/lib/db";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function MarketImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const market = await prisma.market.findUnique({ where: { slug }, select: { question: true, probability: true, topic: true } });
  const question = market?.question ?? "TriggerPointGlobal";
  const chance = market ? `${Math.round(market.probability * 1000) / 10}%` : "";
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#f4f4ef",
          color: "#181c18",
          padding: 72,
          fontFamily: "Georgia, serif",
        }}
      >
        <div style={{ fontSize: 28, letterSpacing: 4, textTransform: "uppercase" }}>{market?.topic ?? "TriggerPoint"}</div>
        <div style={{ fontSize: 64, lineHeight: 1.15, maxWidth: 980 }}>{question}</div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 42 }}>
          <span>{chance}</span>
          <span style={{ fontSize: 28 }}>TriggerPointGlobal</span>
        </div>
      </div>
    ),
    size,
  );
}
