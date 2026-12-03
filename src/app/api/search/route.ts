import { NextResponse } from "next/server";
import { TOPICS } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { apiError } from "@/lib/http";

export async function GET(request: Request) {
  try {
    const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
    if (q.length < 1) return NextResponse.json({ markets: [], users: [], comments: [], topics: [] });
    const [markets, users, comments] = await Promise.all([
      prisma.market.findMany({
        where: { question: { contains: q } },
        orderBy: { volume: "desc" },
        take: 6,
        select: { slug: true, question: true, probability: true, topic: true },
      }),
      prisma.user.findMany({
        where: { OR: [{ username: { contains: q } }, { name: { contains: q } }] },
        take: 5,
        select: { username: true, name: true, avatarColor: true },
      }),
      prisma.comment.findMany({
        where: { deleted: false, body: { contains: q } },
        take: 4,
        orderBy: { createdAt: "desc" },
        select: { id: true, body: true, market: { select: { slug: true } } },
      }),
    ]);
    const topics = TOPICS.filter((topic) => topic.id !== "all" && (topic.label.toLowerCase().includes(q.toLowerCase()) || topic.id.includes(q.toLowerCase()))).map((topic) => ({
      id: topic.id,
      label: topic.label,
    }));
    return NextResponse.json({
      markets,
      users,
      topics,
      comments: comments.map((comment) => ({ id: comment.id, body: comment.body.slice(0, 140), slug: comment.market.slug })),
    });
  } catch (error) {
    return apiError(error);
  }
}
