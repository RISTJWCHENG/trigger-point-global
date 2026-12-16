import Link from "next/link";
import { notFound } from "next/navigation";
import { MarketCard } from "@/components/market-card";
import { TopicBlurb, TopicName } from "@/components/topic-name";
import { TopicFollow } from "@/components/topic-follow";
import { TOPICS } from "@/lib/constants";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getFeed, getTopics } from "@/lib/queries";

export default async function TopicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const topic = TOPICS.find((item) => item.id === slug);
  if (!topic || topic.id === "all") notFound();
  const user = await getCurrentUser();
  const [markets, summaries, follow] = await Promise.all([
    getFeed({ topic: topic.id, userId: user?.id }),
    getTopics(),
    user ? prisma.topicFollow.findUnique({ where: { userId_topic: { userId: user.id, topic: topic.id } } }) : null,
  ]);
  const summary = summaries.find((item) => item.id === topic.id);
  return (
    <div className="mx-auto max-w-[860px] px-4 py-6 lg:px-8">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Topic</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-medium tracking-tight"><TopicName id={topic.id} /></h1>
          <p className="mt-1 text-sm text-secondary"><TopicBlurb id={topic.id} /></p>
        </div>
        <TopicFollow topicId={topic.id} initial={Boolean(follow)} signedIn={Boolean(user)} />
      </div>
      <p className="mt-3 text-xs text-muted">
        {summary ? `${summary.open} open · ${summary.count} total` : "No markets yet"}
      </p>
      <div className="mt-5 space-y-3">
        {markets.length === 0 ? (
          <div className="surface px-4 py-10 text-center text-sm text-secondary">Nothing is filed under {topic.label} yet.</div>
        ) : (
          markets.map((market) => <MarketCard key={market.slug} market={market} signedIn={Boolean(user)} />)
        )}
      </div>
      <p className="mt-6 text-sm">
        <Link href="/topics" className="text-secondary underline decoration-line underline-offset-2">
          All topics
        </Link>
      </p>
    </div>
  );
}
