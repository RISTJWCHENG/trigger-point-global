import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CreateForm } from "@/components/create-form";
import { EmptyResults } from "@/components/command-bar";
import { FeedHeader, type FeedQuery } from "@/components/feed-header";
import { FeedRail } from "@/components/feed-rail";
import { MarketCard } from "@/components/market-card";
import { MarketView } from "@/components/market-view";
import { PortfolioView } from "@/components/portfolio-view";
import { Shell, type ShellUser } from "@/components/shell";
import type { MarketCard as Card, MarketDetail, PortfolioData } from "@/lib/types";
import { go, usePathname, useSearchParams } from "../shims/navigation";
import { anonymousActors, actors, currentIdentity, localDemoAllowed, restoreIdentity, signInDemo, signInInternetIdentity, signOut, ids } from "./agent";
import "@/app/globals.css";

document.documentElement.style.setProperty("--font-outfit", "Outfit");
document.documentElement.style.setProperty("--font-fraunces", "Fraunces");

function num(value: unknown) {
  if (typeof value === "bigint") return Number(value);
  return Number(value ?? 0);
}
function text(value: unknown) {
  return typeof value === "string" ? value : "";
}
function opt(value: unknown) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}
function ok(value: { Ok?: unknown; Err?: string }) {
  if (value && "Err" in value && value.Err) throw new Error(value.Err);
  return value.Ok;
}

function toCard(row: Record<string, unknown>, shard = ids.market): Card {
  const resolution = opt(row.resolution);
  return {
    slug: text(row.slug),
    question: text(row.question),
    type: "BINARY",
    topic: text(row.topic),
    probability: Number(row.probability ?? 0),
    volume: Number(row.volume ?? 0),
    traders: num(row.traders),
    closeAt: new Date(num(row.close_at_ms)).toISOString(),
    createdAt: new Date(num(row.created_at_ms) || Date.now()).toISOString(),
    resolution: typeof resolution === "string" ? resolution : null,
    resolutionProb: null,
    creator: { username: text(row.creator_name) || "desk", name: text(row.creator_name) || "Desk", avatarColor: "#3d4f63" },
    answers: [],
    change24h: null,
    spark: [],
    ...(shard ? {} : {}),
  };
}

function toDetail(row: Record<string, unknown>): MarketDetail {
  const card = toCard(row);
  return {
    ...card,
    id: card.slug,
    description: text(row.description),
    poolYes: Number(row.yes ?? 0),
    poolNo: Number(row.no ?? 0),
    p: Number(row.p ?? 0.5),
    ante: Number(row.ante ?? 0),
    pot: Number(row.pot ?? 0),
    liquidity: Number(row.ante ?? 0),
    creatorBlocked: false,
    creatorId: text(row.creator),
    related: [],
    resolvedAt: card.resolution ? card.createdAt : null,
    resolutionNote: "",
    updates: [],
    bookmarked: false,
    holdings: [],
    points: [],
    comments: [],
    trades: [],
    holders: [],
    limitOrders: [],
    orderBook: { yes: [], no: [] },
    myVote: null,
    creatorRecord: { created: 1, resolved: 0, recent: [] },
    disputes: [],
  };
}

async function handleApi(url: string, init?: RequestInit) {
  const method = init?.method || "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.startsWith("/api/search")) return Response.json({ markets: [], users: [], topics: [], comments: [] });
  if (url === "/api/auth/signout") {
    await signOut();
    return Response.json({ ok: true });
  }
  if (url === "/api/settings" || url === "/api/settings/api-key") return Response.json({ ok: true, apiKey: null });
  if (!currentIdentity()) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { market, ledger } = await actors();
  if (url === "/api/bonus") {
    const result = ok((await ledger.claim_bonus()) as { Ok?: number; Err?: string }) as number;
    return Response.json({ awarded: true, balance: result, message: "50 TP added." });
  }
  if (url === "/api/markets" && method === "POST") {
    const slug = text(body.question).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
    const close = Date.parse(text(body.closeAt));
    const result = ok(
      (await market.create_binary(slug, text(body.question), text(body.description), "Tech", Number(body.ante) || 100, Number(body.probability) || 0.5, BigInt(Number.isNaN(close) ? Date.now() + 86_400_000 * 30 : close))) as {
        Ok?: string;
        Err?: string;
      },
    );
    return Response.json({ slug: result });
  }
  const bet = url.match(/^\/api\/markets\/([^/]+)\/(bet|sell|limit)$/);
  if (bet && method === "POST") {
    const [, slug, kind] = bet;
    const idem = `${Date.now()}`;
    if (kind === "bet") {
      const raw = ok((await market.buy(slug, text(body.outcome) || "YES", Number(body.amount), idem)) as { Ok?: string; Err?: string }) as string;
      const [shares, after] = raw.split("|").map(Number);
      const balance = Number(await ledger.my_balance());
      return Response.json({ shares, probAfter: after, outcome: body.outcome, balance });
    }
    if (kind === "sell") {
      const raw = ok((await market.sell(slug, text(body.outcome) || "YES", Number(body.shares), idem)) as { Ok?: string; Err?: string }) as string;
      const [amount, after] = raw.split("|").map(Number);
      return Response.json({ amount, probAfter: after, realizedPnl: 0 });
    }
    return Response.json({ error: "Limit orders on the replica are not in this slice" }, { status: 400 });
  }
  return Response.json({ error: "This call is not on the replica yet" }, { status: 400 });
}

const originalFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (url.startsWith("/api/")) return handleApi(url, init);
  return originalFetch(input, init);
}) as typeof window.fetch;

function queryFrom(params: URLSearchParams): FeedQuery {
  return {
    q: params.get("q") || "",
    topic: params.get("topic") || "",
    topics: params.get("topics") || "",
    sort: params.get("sort") || "",
    type: params.get("type") || "",
    types: params.get("types") || "",
    fy: params.get("fy") || "0",
    saved: params.get("saved") || "",
    status: params.get("status") || "",
    closing: params.get("closing") || "",
    closeBefore: params.get("closeBefore") || "",
    pmin: params.get("pmin") || "",
    pmax: params.get("pmax") || "",
    vmin: params.get("vmin") || "",
    lmin: params.get("lmin") || "",
    creator: params.get("creator") || "",
    mine: params.get("mine") || "",
    view: params.get("view") || "",
  };
}

function SignIn() {
  const [error, setError] = useState("");
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-2xl font-medium">Sign in</h1>
      <p className="mt-2 text-sm text-secondary">Internet Identity is the account. The demo identity exists only on a local replica.</p>
      {error && <p className="mt-3 text-sm text-no">{error}</p>}
      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          className="btn-primary h-11"
          onClick={() => void signInInternetIdentity().then(() => go("/")).catch((reason: Error) => setError(reason.message))}
        >
          Sign in with Internet Identity
        </button>
        {localDemoAllowed() && (
          <button type="button" data-testid="demo-login" className="btn h-11 border border-line bg-card" onClick={() => void signInDemo().then(() => go("/"))}>
            Demo identity (local replica only)
          </button>
        )}
      </div>
    </div>
  );
}

function Home({ user }: { user: ShellUser | null }) {
  const [params] = useSearchParams();
  const query = queryFrom(params);
  const [cards, setCards] = useState<Card[]>([]);
  const [shards, setShards] = useState(0);
  const [alert, setAlert] = useState("");
  useEffect(() => {
    let stop = false;
    void (async () => {
      const { router, market } = await anonymousActors();
      const reg = (await router.registry()) as { market_shards: unknown[]; alert: string };
      if (stop) return;
      setShards(reg.market_shards.length);
      setAlert(reg.alert || "");
      const rows = (await market.list_markets(0, 20)) as Record<string, unknown>[];
      const needle = query.q.toLowerCase();
      setCards(rows.map((row) => toCard(row)).filter((card) => !needle || card.question.toLowerCase().includes(needle)));
    })().catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [query.q]);
  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 lg:px-8">
      <p className="mb-3 text-xs text-muted" data-testid="shard-count">
        Market shards {shards}
        {alert ? ` · ${alert}` : ""}
      </p>
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start xl:gap-8">
        <div>
          <FeedHeader query={query} signedIn={Boolean(user)} resultCount={cards.length} savedSearches={[]} recentSearches={[]} />
          <div className="mt-4 space-y-3">
            {cards.length === 0 ? <EmptyResults tips={[]} /> : cards.map((card) => <MarketCard key={card.slug} market={card} signedIn={Boolean(user)} />)}
          </div>
        </div>
        <aside className="mt-6 hidden xl:block">
          <FeedRail movers={[]} trades={[]} signedIn={Boolean(user)} bonusAvailable />
        </aside>
      </div>
    </div>
  );
}

function MarketPage({ slug }: { slug: string }) {
  const [market, setMarket] = useState<MarketDetail | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    void anonymousActors().then(async ({ market: actor }) => {
      const row = (await actor.get_market(slug)) as [] | [Record<string, unknown>];
      if (row[0]) setMarket(toDetail(row[0]));
    });
    if (currentIdentity()) {
      void actors().then(async ({ ledger }) => setBalance(Number(await ledger.my_balance())));
    }
  }, [slug]);
  if (!market) return <p className="px-8 py-10 text-sm text-secondary">Loading market…</p>;
  const user = currentIdentity()
    ? { id: currentIdentity()!.getPrincipal().toText(), username: "you", name: "You", balance: balance ?? 0, avatarColor: "#3d4f63", unread: 0 }
    : null;
  return <MarketView market={market} user={user} />;
}

function Portfolio({ user }: { user: ShellUser }) {
  const data: PortfolioData = {
    user: { ...user, username: user.username, bio: "Internet Identity principal.", createdAt: new Date().toISOString(), balance: user.balance, startingBalance: 1000 },
    isOwn: true,
    followers: 0,
    following: 0,
    viewerFollows: false,
    calibration: { score: null, points: [] },
    netWorth: user.balance,
    cash: user.balance,
    positionValue: 0,
    profit: user.balance - 1000,
    volume: 0,
    positions: [],
    settled: [],
    trades: [],
    created: [],
    saved: [],
    worth: [],
  };
  return <PortfolioView data={data} />;
}

function App() {
  const path = usePathname();
  const [user, setUser] = useState<ShellUser | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void restoreIdentity().then(async () => {
      const who = currentIdentity();
      if (!who) {
        setUser(null);
        setReady(true);
        return;
      }
      const { ledger } = await actors();
      const balance = Number(await ledger.open_account());
      const principal = who.getPrincipal().toText();
      setUser({ id: principal, username: principal.slice(0, 8), name: sessionStorage.getItem("tpg-demo") ? "Local demo" : "Internet Identity", balance, avatarColor: "#3d4f63", unread: 0 });
      setReady(true);
    });
  }, [path]);
  if (!ids.router || !ids.market || !ids.ledger) {
    return <p className="px-8 py-10 text-sm">Canister ids are missing. Run scripts/dfx-deploy.sh so the frontend build receives them.</p>;
  }
  return (
    <Shell user={user}>
      {!ready ? (
        <p className="px-8 py-10 text-sm text-secondary">Loading the replica…</p>
      ) : path.startsWith("/market/") ? (
        <MarketPage slug={decodeURIComponent(path.slice("/market/".length))} />
      ) : path === "/portfolio" ? (
        user ? <Portfolio user={user} /> : <SignIn />
      ) : path === "/create" ? (
        <div className="mx-auto max-w-3xl px-4 py-6">{user ? <CreateForm balance={user.balance} /> : <SignIn />}</div>
      ) : path === "/settings" || path === "/signin" ? (
        <SignIn />
      ) : (
        <Home user={user} />
      )}
    </Shell>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
