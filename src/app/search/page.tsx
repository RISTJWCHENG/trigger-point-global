import Link from "next/link";
import { MarketCard } from "@/components/market-card";
import { SaveSearch } from "@/components/save-search";
import { TopicSelect } from "@/components/topic-name";
import { getCurrentUser } from "@/lib/auth";
import { TYPE_FILTERS } from "@/lib/constants";
import { getFeed } from "@/lib/queries";
import { listSavedSearches } from "@/lib/market-service";
import { cn } from "@/lib/format";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = {
    q: one(params.q),
    topic: one(params.topic) || "all",
    type: one(params.type) || "all",
    status: one(params.status) || "all",
    closing: one(params.closing) || "any",
  };
  const user = await getCurrentUser();
  const markets = await getFeed({ ...query, userId: user?.id, sort: query.status === "resolved" ? "resolved" : "trending" });
  const saved = user ? await listSavedSearches(user.id) : [];
  const search = new URLSearchParams();
  if (query.q) search.set("q", query.q);
  if (query.topic !== "all") search.set("topic", query.topic);
  if (query.type !== "all") search.set("type", query.type);
  if (query.status !== "all") search.set("status", query.status);
  if (query.closing !== "any") search.set("closing", query.closing);

  return (
    <div className="mx-auto max-w-[860px] px-4 py-6 lg:px-8">
      <h1 className="text-2xl font-medium tracking-tight">Search</h1>
      <p className="mt-1 text-sm text-secondary">Filter by status, topic, type, and how soon a market closes.</p>
      <form className="mt-4 space-y-3" action="/search">
        <input name="q" defaultValue={query.q} placeholder="Question, trader, or answer" className="field" aria-label="Search" data-testid="search-q" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select name="status" label="Status" value={query.status} options={[["all", "Any status"], ["open", "Open"], ["resolved", "Resolved"]]} />
          <Select name="closing" label="Closing" value={query.closing} options={[["any", "Any close"], ["7d", "Within 7 days"], ["30d", "Within 30 days"]]} />
          <TopicSelect value={query.topic} />
          <Select name="type" label="Type" value={query.type} options={TYPE_FILTERS.map((item) => [item.id, item.label])} />
        </div>
        <button type="submit" className="btn-primary h-10 px-4" data-testid="search-submit">
          Search
        </button>
      </form>
      {user && <SaveSearch query={search.toString()} />}
      {saved.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          {saved.map((item) => (
            <Link key={item.id} href={`/search?${item.query}`} className="rounded-full bg-pill px-3 py-1 text-secondary hover:text-ink">
              {item.label}
            </Link>
          ))}
        </div>
      )}
      <div className="mt-5 space-y-3">
        {markets.length === 0 ? (
          <p className="text-sm text-secondary">No markets match those filters.</p>
        ) : (
          markets.map((market) => <MarketCard key={market.slug} market={market} signedIn={Boolean(user)} />)
        )}
      </div>
    </div>
  );
}

function Select({ name, label, value, options }: { name: string; label: string; value: string; options: readonly (readonly [string, string])[] }) {
  return (
    <label className="block text-sm text-secondary">
      {label}
      <select name={name} defaultValue={value} className={cn("field mt-1")} aria-label={label}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
