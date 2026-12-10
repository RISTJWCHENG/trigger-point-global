import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { apiError } from "@/lib/http";
import { toPublicUser } from "@/lib/public-api";
import { guardPublicRead } from "@/lib/public-read";

export async function GET(request: Request, context: { params: Promise<{ username: string }> }) {
  try {
  await guardPublicRead(request, "v0-user");
  const { username } = await context.params;
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) return NextResponse.json({ error: "User not found", code: "not_found" }, { status: 404 });
  const [followerCount, followingCount] = await Promise.all([
    prisma.follow.count({ where: { followingId: user.id } }),
    prisma.follow.count({ where: { followerId: user.id } }),
  ]);
  return NextResponse.json(toPublicUser({ ...user, followerCount, followingCount }));
  } catch (error) {
    return apiError(error);
  }
}
