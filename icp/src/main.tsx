import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { CreateForm } from "@/components/create-form";
import { SettingsForm } from "@/components/settings-form";
import { EmptyResults } from "@/components/command-bar";
import { FeedHeader, type FeedQuery } from "@/components/feed-header";
import { FeedRail } from "@/components/feed-rail";
import { NotificationsView } from "@/components/notifications-view";
import { MarketCard } from "@/components/market-card";
import { MarketView } from "@/components/market-view";
import { PortfolioView } from "@/components/portfolio-view";
import { Shell, type ShellUser } from "@/components/shell";
import { TOPICS } from "@/lib/constants";
import { parseBuyReceipt } from "@/lib/trade-receipt";
import type { MarketCard as Card, MarketDetail, PortfolioData } from "@/lib/types";
import { encodeIndependentSide } from "@/lib/independent";
import { setMarketPrefetch } from "@/lib/market-nav";
import { avatarColorForKey } from "@/lib/comment-enrich";
import { useI18n } from "@/components/lang";
import { TopicBlurb, TopicName } from "@/components/topic-name";
import { go, usePathname, useRevision, useSearchParams } from "../shims/navigation";
import { anonymousActors, actors, currentIdentity, localDemoAllowed, preloadAuthClient, restoreIdentity, signInDemo, signInInternetIdentity, signOut, ids } from "./agent";
import { safeNext } from "@/lib/client";
import { applyCardActivity, cachedMarket, loadMarketCore, loadMarketSocial, prefetchMarket, text, toCard, whoText } from "./market-load";
import {
  feedCacheKey,
  peekDetail,
  peekFeed,
  peekLeaders,
  peekNotes,
  peekPortfolio,
  peekRegistry,
  rememberCard,
  saveFeed,
  saveLeaders,
  saveListed,
  saveNotes,
  savePortfolio,
  saveRegistry,
} from "./replica-cache";
import "@/app/globals.css";

setMarketPrefetch((slug) => {
  void prefetchMarket(slug);
});

document.documentElement.style.setProperty("--font-inter", "Inter");
document.documentElement.style.setProperty("--font-fraunces", "Fraunces");

function ok(value: { Ok?: unknown; Err?: string }) {
  if (value && "Err" in value && value.Err) throw new Error(value.Err);
  return value.Ok;
}

async function handleApi(url: string, init?: RequestInit) {
  const method = init?.method || "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.startsWith("/api/search/save") && method === "POST") {
    const label = text(body.label).slice(0, 80);
    const query = text(body.query).slice(0, 500);
    if (!label || !query) return Response.json({ error: "Name the search" }, { status: 400 });
    const next = [{ id: String(Date.now()), label, query }, ...readSaved().filter((row) => row.query !== query)].slice(0, 12);
    localStorage.setItem("tpg-saved", JSON.stringify(next));
    return Response.json({ ok: true });
  }
  if (url.startsWith("/api/search/recent")) return Response.json({ ok: true });
  const preview = url.match(/^\/api\/markets\/([^/]+)\/preview$/);
  if (preview && method === "GET") {
    const detail = peekDetail(preview[1]) ?? (await loadMarketCore(preview[1]));
    if (!detail) return Response.json({ error: "Market not found" }, { status: 404 });
    return Response.json(detail);
  }
  const like = url.match(/^\/api\/comments\/([^/]+)\/like$/);
  if (like && method === "POST") {
    if (!currentIdentity()) return Response.json({ error: "Sign in first" }, { status: 401 });
    let stored: Record<string, boolean> = {};
    try {
      stored = JSON.parse(localStorage.getItem("tpg-comment-likes") || "{}") as Record<string, boolean>;
    } catch {
      stored = {};
    }
    const liked = !stored[like[1]];
    stored[like[1]] = liked;
    localStorage.setItem("tpg-comment-likes", JSON.stringify(stored));
    return Response.json({ liked, likes: liked ? 1 : 0 });
  }
  if (url.startsWith("/api/search")) {
    const q = new URL(url, "http://desk.local").searchParams.get("q") || "";
    try {
      const { router } = await anonymousActors();
      const hits = (await router.search(q, "", "", 0, 8)) as Record<string, unknown>[];
      return Response.json({
        markets: hits.map((row) => ({ slug: text(row.slug), question: text(row.question), probability: Number(row.probability), topic: text(row.topic) })),
        users: [],
        topics: [],
        comments: [],
      });
    } catch {
      return Response.json({ markets: [], users: [], topics: [], comments: [] });
    }
  }
  if (url === "/api/auth/signout") {
    await signOut();
    return Response.json({ ok: true });
  }
  if (url === "/api/settings/api-key") {
    if (!currentIdentity()) return Response.json({ error: "Sign in first" }, { status: 401 });
    const { ledger } = await actors();
    if (method === "GET") {
      const tail = String(await ledger.api_key_tail());
      return Response.json({ apiKey: tail || null });
    }
    if (text(body.action) === "revoke") {
      await ledger.revoke_api_key();
      return Response.json({ apiKey: null });
    }
    const minted = ok((await ledger.rotate_api_key()) as { Ok?: string; Err?: string }) as string;
    return Response.json({ apiKey: minted });
  }
  if (url === "/api/settings") {
    if (method === "POST" && currentIdentity()) {
      const { ledger, market } = await actors();
      if (text(body.name)) {
        const named = (await ledger.set_name(text(body.name))) as { Err?: string };
        if (named?.Err) return Response.json({ error: named.Err }, { status: 400 });
        await market.rename_mine(text(body.name));
      }
      if (text(body.handle) && ledger.set_handle) {
        const handled = (await ledger.set_handle(text(body.handle))) as { Err?: string };
        if (handled?.Err) return Response.json({ error: handled.Err }, { status: 400 });
      }
    }
    return Response.json({ ok: true, apiKey: null });
  }
  if (!currentIdentity()) return Response.json({ error: "Sign in first" }, { status: 401 });
  const { market, ledger, social } = await actors();
  if (url === "/api/bonus") {
    const result = ok((await ledger.claim_bonus()) as { Ok?: number; Err?: string }) as number;
    return Response.json({ awarded: true, balance: result, message: "50 TP added." });
  }
  if (url === "/api/markets" && method === "POST") {
    const slug = text(body.question).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);
    const close = Date.parse(text(body.closeAt));
    const closeAt = BigInt(Number.isNaN(close) ? Date.now() + 86_400_000 * 30 : close);
    const topicId = text(body.topic) || "tech";
    const topic = TOPICS.find((item) => item.id === topicId)?.label || topicId;
    const ante = Number(body.ante) || 100;
    const kind = text(body.type) || "BINARY";
    const scalar = body.scalar as { low?: number; high?: number; estimate?: number; unit?: string; label?: string } | undefined;
    const created = kind === "BINARY"
      ? await market.create_binary(slug, text(body.question), text(body.description), topic, ante, Number(body.probability) || 0.5, closeAt)
      : await market.create_choice(
          slug,
          text(body.question),
          text(body.description),
          topic,
          kind,
          kind === "SCALAR"
            ? [text(scalar?.label) || "Value", text(scalar?.unit)]
            : ((body.answers as { text?: string }[]) || []).map((answer) => text(answer.text) || "Answer"),
          kind === "SCALAR"
            ? [Number(scalar?.low), Number(scalar?.high), Number(scalar?.estimate)]
            : ((body.answers as { probability?: number }[]) || []).map((answer) => Number(answer.probability) || (kind === "INDEPENDENT" ? 0.5 : 0)),
          ante,
          closeAt,
        );
    return Response.json({ slug: ok(created as { Ok?: string; Err?: string }) });
  }
  const resolve = url.match(/^\/api\/markets\/([^/]+)\/resolve$/);
  if (resolve && method === "POST") {
    let flag = text(body.resolution);
    if (flag === "MKT") flag = `MKT:${Number(body.probability)}`;
    if (flag === "ANSWER") flag = `ANSWER:${text(body.answerId)}`;
    if (flag === "SCALAR") flag = `SCALAR:${Number(body.value ?? body.probability)}`;
    if (flag === "INDEPENDENT") {
      const outcomes = (body.outcomes ?? {}) as Record<string, string>;
      flag = `INDEP:${Object.entries(outcomes).map(([id, side]) => `${id}=${side === "YES" ? "YES" : "NO"}`).join(",")}`;
    }
    if (flag === "MKT_MULTI") return Response.json({ error: "Split resolutions are not on the replica yet" }, { status: 400 });
    ok((await market.resolve_market(resolve[1], flag)) as { Ok?: string; Err?: string });
    return Response.json({ ok: true });
  }
  const alert = url.match(/^\/api\/markets\/([^/]+)\/alert$/);
  if (alert) {
    const social = (await actors()).social;
    if (!social?.set_alert) return Response.json({ error: "Alerts are not on this replica" }, { status: 400 });
    if (method === "GET") {
      const rows = (await social.alerts_for(alert[1])) as { slug: string; direction: string; threshold: number; active: boolean }[];
      return Response.json({ alerts: rows });
    }
    const direction = text(body.direction) === "below" ? "below" : "above";
    const saved = (await social.set_alert(alert[1], direction, Number(body.threshold))) as { Err?: string };
    if (saved?.Err) return Response.json({ error: saved.Err }, { status: 400 });
    return Response.json({ ok: true });
  }
  if (url === "/api/trading-balance" && method === "GET") {
    let trading: number | null = null;
    if (market.my_trading_balance) {
      try {
        trading = Number(await market.my_trading_balance());
      } catch {
        trading = null;
      }
    }
    const wallet = Number(await ledger.my_balance());
    return Response.json({ trading, wallet });
  }
  if (url === "/api/trading-balance" && method === "POST") {
    const amount = Number(body.amount);
    const key = text(body.key) || `${Date.now()}`;
    const action = text(body.action) === "withdraw" ? "withdraw" : "deposit";
    const call = async () =>
      action === "withdraw"
        ? ((await market.withdraw_trading_balance(amount, key)) as { Ok?: number; Err?: string })
        : ((await market.deposit_trading_balance(amount, key)) as { Ok?: number; Err?: string });
    let result: { Ok?: number; Err?: string };
    try {
      result = await call();
    } catch {
      result = await call();
    }
    if (result?.Err) return Response.json({ error: result.Err }, { status: 400 });
    const trading = Number(result?.Ok);
    const wallet = Number(await ledger.my_balance());
    return Response.json({ trading, wallet });
  }
  const bet = url.match(/^\/api\/markets\/([^/]+)\/(bet|sell|limit)$/);
  if (bet && method === "POST") {
    const [, slug, kind] = bet;
    const idem = `${Date.now()}`;
    if (kind === "bet") {
      const side = text(body.answerId) && (text(body.outcome) === "YES" || text(body.outcome) === "NO")
        ? encodeIndependentSide(text(body.answerId), text(body.outcome) as "YES" | "NO")
        : text(body.outcome) || text(body.answerId) || "YES";
      const raw = ok((await market.buy(slug, side, Number(body.amount), idem)) as { Ok?: string; Err?: string }) as string;
      const parsed = parseBuyReceipt(raw);
      const balance = parsed.balance === null && parsed.trading === null ? Number(await ledger.my_balance()) : parsed.balance;
      const before = Number(body.before);
      if (social?.note_price && Number.isFinite(before) && Number.isFinite(parsed.probAfter)) {
        void social.note_price(slug, before, parsed.probAfter, "").catch(() => {});
      }
      return Response.json({ shares: parsed.shares, probAfter: parsed.probAfter, outcome: side, balance, tradingBalance: parsed.trading });
    }
    if (kind === "sell") {
      const side = text(body.answerId) && (text(body.outcome) === "YES" || text(body.outcome) === "NO")
        ? encodeIndependentSide(text(body.answerId), text(body.outcome) as "YES" | "NO")
        : text(body.outcome) || text(body.answerId) || "YES";
      const raw = ok((await market.sell(slug, side, Number(body.shares), idem)) as { Ok?: string; Err?: string }) as string;
      const parsed = parseBuyReceipt(raw);
      return Response.json({ amount: parsed.shares, probAfter: parsed.probAfter, realizedPnl: 0, tradingBalance: parsed.trading });
    }
    const outcome = text(body.answerId) && (text(body.outcome) === "YES" || text(body.outcome) === "NO")
      ? encodeIndependentSide(text(body.answerId), text(body.outcome) as "YES" | "NO")
      : text(body.outcome) || text(body.answerId) || "YES";
    const raw = ok((await market.place_limit(slug, outcome, Number(body.amount), Number(body.limitProb), idem)) as { Ok?: string; Err?: string }) as string;
    const [status, remaining, probability] = raw.split("|");
    return Response.json({ status, remaining: Number(remaining), probability: Number(probability) });
  }
  const cancelOrder = url.match(/^\/api\/orders\/([^/]+)\/cancel$/);
  if (cancelOrder && method === "POST") {
    if (!market) return Response.json({ error: "Market canister is not configured" }, { status: 400 });
    const slug = window.location.pathname.match(/^\/market\/([^/]+)/)?.[1];
    if (!slug) return Response.json({ error: "Open the market to cancel this order" }, { status: 400 });
    ok((await market.cancel_limit(decodeURIComponent(slug), cancelOrder[1])) as { Ok?: string; Err?: string });
    return Response.json({ ok: true });
  }
  if (!social) return Response.json({ error: "The social canister is not configured" }, { status: 400 });
  const comment = url.match(/^\/api\/markets\/([^/]+)\/comments$/);
  if (comment && method === "POST") {
    const row = ok((await social.add_comment(comment[1], text(body.body), text(body.parentId))) as { Ok?: Record<string, unknown>; Err?: string }) as Record<string, unknown>;
    return Response.json({ id: text(row.id) });
  }
  const vote = url.match(/^\/api\/markets\/([^/]+)\/vote$/);
  if (vote && method === "POST") {
    await social.cast_vote(vote[1], text(body.answerId));
    return Response.json({ ok: true });
  }
  const bookmark = url.match(/^\/api\/markets\/([^/]+)\/bookmark$/);
  if (bookmark && method === "POST") {
    const saved = Boolean(await social.bookmark(bookmark[1]));
    return Response.json({ saved });
  }
  const report = url.match(/^\/api\/markets\/([^/]+)\/report$/);
  if (report && method === "POST") {
    const flagged = (await social.file_flag(report[1], text(body.reason) || text(body.note))) as { Err?: string };
    if (flagged?.Err) return Response.json({ error: flagged.Err }, { status: 400 });
    return Response.json({ ok: true });
  }
  const dispute = url.match(/^\/api\/markets\/([^/]+)\/dispute$/);
  if (dispute && method === "POST") {
    const filed = (await social.file_dispute(dispute[1], text(body.body))) as { Err?: string };
    if (filed?.Err) return Response.json({ error: filed.Err }, { status: 400 });
    return Response.json({ ok: true });
  }
  const profileFollow = url.match(/^\/api\/profile\/([^/]+)\/follow$/);
  if (profileFollow && method === "POST") {
    const on = await social.follow(profileFollow[1], body.follow !== false);
    return Response.json({ following: on });
  }
  const topicFollow = url.match(/^\/api\/topics\/([^/]+)\/follow$/);
  if (topicFollow && method === "POST") {
    const on = await social.follow(`topic:${topicFollow[1]}`, body.follow !== false);
    return Response.json({ following: on });
  }
  if (url === "/api/notifications/read" && method === "POST") {
    await social.mark_read(text(body.id));
    return Response.json({ ok: true });
  }
  return Response.json({ error: "This call is not on the replica yet" }, { status: 400 });
}

const originalFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (url.startsWith("/api/")) return handleApi(url, init);
  return originalFetch(input, init);
}) as typeof window.fetch;

function readSaved() {
  try {
    const stored = JSON.parse(localStorage.getItem("tpg-saved") || "[]") as unknown;
    if (!Array.isArray(stored)) return [];
    return stored
      .filter((row): row is { id?: string; label: string; query: string } => Boolean(row) && typeof (row as { label?: string }).label === "string" && typeof (row as { query?: string }).query === "string")
      .slice(0, 12)
      .map((row, index) => ({ id: row.id || String(index), label: row.label, query: row.query }));
  } catch {
    return [];
  }
}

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
  const { t } = useI18n();
  const [params] = useSearchParams();
  const destination = safeNext(params.get("next"));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    void preloadAuthClient();
  }, []);
  function finish(next: string) {
    go(next);
  }
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-2xl font-medium">{t("signIn")}</h1>
      <p className="mt-2 text-sm text-secondary">{t("iiLead")}</p>
      {error && (
        <p className="mt-3 text-sm text-no" data-testid="signin-error" role="alert">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          data-testid="ii-login"
          className="btn-primary h-11"
          disabled={pending}
          onClick={() => {
            setError("");
            setPending(true);
            void signInInternetIdentity()
              .then(() => finish(destination))
              .catch((reason: Error) => {
                setError(reason.message);
                setPending(false);
              });
          }}
        >
          {pending ? t("openingII") : t("signInII")}
        </button>
        {localDemoAllowed() && (
          <button
            type="button"
            data-testid="demo-login"
            className="btn h-11 border border-line bg-card"
            disabled={pending}
            onClick={() => void signInDemo().then(() => finish(destination))}
          >
            Demo identity (local replica only)
          </button>
        )}
      </div>
    </div>
  );
}

function SignedInRedirect() {
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  useEffect(() => {
    go(next);
  }, [next]);
  return <p className="px-8 py-10 text-sm text-secondary">Continuing…</p>;
}

function Home({ user }: { user: ShellUser | null }) {
  const [params] = useSearchParams();
  const query = queryFrom(params);
  const revision = useRevision();
  const cacheKey = feedCacheKey({
    q: query.q,
    topic: query.topic,
    topics: query.topics,
    status: query.status,
    type: query.type,
    types: query.types,
    creator: query.creator,
    pmin: query.pmin,
    pmax: query.pmax,
    vmin: query.vmin,
    lmin: query.lmin,
    closing: query.closing,
  });
  const cached = peekFeed(cacheKey);
  const cachedRegistry = peekRegistry();
  const [cards, setCards] = useState<Card[]>(cached?.cards ?? []);
  const [leaders, setLeaders] = useState<{ name: string; amount: number }[]>(cached?.leaders ?? peekLeaders() ?? []);
  const [savedSearches, setSavedSearches] = useState(readSaved);
  const [loaded, setLoaded] = useState(Boolean(cached));
  const [shards, setShards] = useState(cached?.shards ?? cachedRegistry?.shards ?? 0);
  const [alert, setAlert] = useState(cached?.alert ?? cachedRegistry?.alert ?? "");
  useEffect(() => {
    setSavedSearches(readSaved());
  }, [revision]);
  useEffect(() => {
    const snapshot = peekFeed(cacheKey);
    if (snapshot) {
      setCards(snapshot.cards);
      setLeaders(snapshot.leaders);
      setShards(snapshot.shards);
      setAlert(snapshot.alert);
      setLoaded(true);
    }
    let stop = false;
    void (async () => {
      const { router, market, ledger } = await anonymousActors();
      const numOr = (value: string) => (value ? Number(value) : -1);
      const closing = query.closing === "24h" ? 86_400_000 : query.closing === "7d" ? 7 * 86_400_000 : query.closing === "30d" ? 30 * 86_400_000 : 0;
      const [reg, listed, hits] = await Promise.all([
        router.registry() as Promise<{ market_shards: unknown[]; alert: string }>,
        market.list_markets(0, 20) as Promise<Record<string, unknown>[]>,
        router.search_feed(
          query.q,
          [query.topic, query.topics].filter(Boolean).join(","),
          query.status,
          [query.type, query.types].filter(Boolean).join(","),
          query.creator,
          numOr(query.pmin) / (query.pmin ? 100 : 1),
          numOr(query.pmax) / (query.pmax ? 100 : 1),
          numOr(query.vmin),
          numOr(query.lmin),
          BigInt(closing),
          BigInt(0),
          0,
          20,
        ) as Promise<Record<string, unknown>[]>,
      ]);
      if (stop) return;
      saveListed(listed);
      saveRegistry({ shards: reg.market_shards.length, alert: reg.alert || "" });
      setShards(reg.market_shards.length);
      setAlert(reg.alert || "");
      const full = new Map(listed.map((row) => [text(row.slug), row]));
      const source = hits.length ? hits : listed;
      const next: Card[] = [];
      const rows = new Map<string, { row: Record<string, unknown>; extra?: Record<string, unknown> }>();
      for (const row of source) {
        const extra = full.get(text(row.slug));
        const kind = text(row.kind) || text(extra?.kind) || "BINARY";
        const card = toCard({
          ...row,
          ...(extra || {}),
          traders: extra?.traders ?? row.traders,
          volume: extra?.volume ?? row.volume,
          probability: extra?.probability ?? row.probability,
          creator_name: extra?.creator_name || row.creator_name || row.creator,
          kind,
          close_at_ms: extra?.close_at_ms ?? row.close_at_ms,
          created_at_ms: extra?.created_at_ms ?? row.created_at_ms,
        });
        const previous = snapshot?.cards.find((item) => item.slug === card.slug);
        next.push(previous ? { ...card, answers: previous.answers, spark: previous.spark, scalar: previous.scalar ?? card.scalar, type: previous.type === "BINARY" && card.type === "BINARY" ? previous.type : card.type } : card);
        rows.set(card.slug, { row, extra });
      }
      if (stop) return;
      setCards(next);
      for (const card of next) rememberCard(card);
      setLoaded(true);
      const activitySlugs = [...new Set([...next.filter((card) => card.type !== "POLL").map((card) => card.slug), ...listed.filter((row) => Number(row.volume) > 0).map((row) => text(row.slug))])];
      const activityRows = await Promise.all(activitySlugs.map(async (slug) => {
        try {
          return [slug, (await market.activity(slug)) as { kind?: string; answers?: Record<string, unknown>[]; points?: { t: bigint; p: number }[]; trades?: Record<string, unknown>[] }] as const;
        } catch {
          return [slug, null] as const;
        }
      }));
      if (stop) return;
      const activity = new Map(activityRows);
      const filled = next.map((card) => {
        const tail = activity.get(card.slug);
        const meta = rows.get(card.slug);
        if (!tail || !meta) return card;
        return applyCardActivity(card, meta.row, meta.extra, tail);
      });
      setCards(filled);
      for (const card of filled) rememberCard(card);
      const totals = new Map<string, number>();
      for (const row of listed) {
        if (Number(row.volume) <= 0) continue;
        const act = activity.get(text(row.slug));
        for (const trade of act?.trades || []) {
          if (text(trade.side) !== "BUY") continue;
          const who = whoText(trade.user);
          if (!who) continue;
          totals.set(who, (totals.get(who) || 0) + Number(trade.amount));
        }
      }
      const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      const named = await Promise.all(ranked.map(async ([principal, amount]) => {
        let name = principal.slice(0, 11);
        try {
          const { Principal } = await import("@dfinity/principal");
          name = String(await ledger.name_of(Principal.fromText(principal)));
        } catch {
          /* keep the short id */
        }
        return { name, amount };
      }));
      if (stop) return;
      setLeaders(named);
      saveLeaders(named);
      saveFeed(cacheKey, { cards: filled, leaders: named, shards: reg.market_shards.length, alert: reg.alert || "" });
    })().catch(() => undefined).finally(() => { if (!stop) setLoaded(true); });
    return () => {
      stop = true;
    };
  }, [cacheKey, query.q, query.topic, query.topics, query.status, query.type, query.types, query.creator, query.pmin, query.pmax, query.vmin, query.lmin, query.closing, revision]);
  const topics = [...cards.reduce((map, card) => {
    const id = TOPICS.find((topic) => topic.label === card.topic)?.id || card.topic.toLowerCase();
    const row = map.get(id) || { id, label: card.topic, count: 0 };
    row.count += 1;
    map.set(id, row);
    return map;
  }, new Map<string, { id: string; label: string; count: number }>()).values()].sort((a, b) => b.count - a.count).slice(0, 5);
  const open = cards.filter((card) => !card.resolution);
  const closingSoon = [...open].sort((a, b) => +new Date(a.closeAt) - +new Date(b.closeAt)).slice(0, 5);
  const fresh = [...cards].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 5);
  const rail = <FeedRail movers={[]} trades={[]} signedIn={Boolean(user)} bonusAvailable topics={topics} closing={closingSoon} fresh={fresh} leaders={leaders} />;
  return (
    <div className="lg:grid lg:grid-cols-10">
    <div className="px-3 py-6 lg:col-span-7 lg:px-4">
      <p className={alert ? "mb-3 text-xs text-muted" : "sr-only"} data-testid="shard-count">
        {alert || `Market shards ${shards}`}
      </p>
      <FeedHeader query={query} signedIn={Boolean(user)} resultCount={cards.length} savedSearches={savedSearches} recentSearches={[]} />
      <div className="mt-4 grid grid-cols-1 items-stretch gap-3 lg:grid-cols-2">
        {!loaded ? <p className="px-1 py-8 text-sm text-secondary lg:col-span-2">Loading the replica…</p> : cards.length === 0 ? <div className="lg:col-span-2"><EmptyResults tips={[]} /></div> : cards.map((card) => <MarketCard key={card.slug} market={card} signedIn={Boolean(user)} />)}
      </div>
      </div>
      <aside className="mt-6 border-line bg-canvas p-0 lg:sticky lg:top-0 lg:col-span-3 lg:mt-0 lg:h-screen lg:overflow-y-auto lg:border-l lg:p-4">{rail}</aside>
    </div>
  );
}

function MarketPage({ slug, user }: { slug: string; user: ShellUser | null }) {
  const [market, setMarket] = useState<MarketDetail | null>(() => cachedMarket(slug));
  const [missing, setMissing] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const revision = useRevision();
  const slugRef = useRef(slug);
  slugRef.current = slug;
  useEffect(() => {
    const seeded = cachedMarket(slug);
    setMarket(seeded);
    setMissing(false);
    let stop = false;
    void (async () => {
      try {
        const detail = await loadMarketCore(slug);
        if (stop || slugRef.current !== slug) return;
        if (!detail) {
          setMissing(true);
          setMarket(null);
          return;
        }
        setMissing(false);
        setMarket(detail);
        const social = await loadMarketSocial(slug, detail);
        if (stop || slugRef.current !== slug) return;
        setMarket(social);
      } catch {
        if (!stop && slugRef.current === slug && !cachedMarket(slug)) setMissing(true);
      }
    })();
    if (user) {
      void actors().then(async ({ ledger }) => {
        const next = Number(await ledger.my_balance());
        if (!stop && slugRef.current === slug) setBalance(next);
      });
    } else {
      setBalance(null);
    }
    return () => {
      stop = true;
    };
  }, [slug, revision, user?.id]);
  if (missing) return <p className="px-8 py-10 text-sm text-secondary">This market is not on the replica.</p>;
  if (!market) return <p className="px-8 py-10 text-sm text-secondary">Loading market…</p>;
  const session = user ? { ...user, balance: balance ?? user.balance } : null;
  const side = new URLSearchParams(window.location.search).get("side");
  const initialOutcome = side === "YES" || side === "NO" ? side : undefined;
  return <MarketView market={market} user={session} initialOutcome={initialOutcome} />;
}

function Portfolio({ user }: { user: ShellUser }) {
  const revision = useRevision();
  const [positions, setPositions] = useState<PortfolioData["positions"]>(peekPortfolio() ?? []);
  useEffect(() => {
    let stop = false;
    void actors().then(async ({ market }) => {
      const rows = (await market.my_positions()) as Record<string, unknown>[];
      if (stop) return;
      const next = rows.map((row) => ({
        slug: text(row.slug),
        question: text(row.question),
        topic: text(row.topic),
        type: (text(row.kind) || "BINARY").toUpperCase() as PortfolioData["positions"][number]["type"],
        side: text(row.kind).toUpperCase() === "SCALAR" ? (text(row.side) === "YES" ? "Higher" : text(row.side) === "NO" ? "Lower" : text(row.side)) : text(row.side),
        outcome: text(row.side) === "YES" || text(row.side) === "NO" ? (text(row.side) as "YES" | "NO") : text(row.side).endsWith(":YES") ? "YES" : text(row.side).endsWith(":NO") ? "NO" : null,
        answerId: text(row.side).includes(":") ? text(row.side).split(":")[0] : text(row.side),
        shares: Number(row.shares),
        mark: Number(row.probability),
        cost: Number(row.invested),
        pnl: Number(row.shares) * Number(row.probability) - Number(row.invested),
        resolved: Boolean(row.resolved),
      }));
      setPositions(next);
      savePortfolio(next);
    });
    return () => {
      stop = true;
    };
  }, [revision]);
  const open = positions.filter((row) => !row.resolved);
  const settled = positions.filter((row) => row.resolved);
  const positionValue = open.reduce((sum, row) => sum + row.shares * row.mark, 0);
  const data: PortfolioData = {
    user: { ...user, username: user.username, bio: "Internet Identity principal.", createdAt: new Date().toISOString(), balance: user.balance, startingBalance: 1000 },
    isOwn: true,
    followers: 0,
    following: 0,
    viewerFollows: false,
    calibration: { score: null, points: [] },
    netWorth: user.balance + positionValue,
    cash: user.balance,
    positionValue,
    profit: user.balance + positionValue - 1000,
    volume: 0,
    positions: open,
    settled,
    trades: [],
    created: [],
    saved: [],
    worth: [],
  };
  return <PortfolioView data={data} />;
}

function Notes() {
  const [items, setItems] = useState<import("@/lib/types").NotificationView[]>(peekNotes() ?? []);
  const revision = useRevision();
  useEffect(() => {
    let stop = false;
    void actors().then(async ({ social }) => {
      if (!social) return;
      const rows = (await social.my_notifications()) as Record<string, unknown>[];
      if (stop) return;
      const next = rows.map((row) => ({
        id: text(row.id),
        type: text(row.kind),
        title: text(row.title),
        body: text(row.body),
        href: text(row.href),
        read: Boolean(row.read),
        createdAt: new Date(Number(row.at)).toISOString(),
      }));
      setItems(next);
      saveNotes(next);
    });
    return () => {
      stop = true;
    };
  }, [revision]);
  return <NotificationsView items={items} />;
}

const CYCLES_WARN = 2_000_000_000_000n;

function asCycles(value: unknown) {
  if (typeof value === "bigint") return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? BigInt(Math.floor(parsed)) : 0n;
}

function formatCycles(cycles: bigint) {
  const whole = cycles / 1_000_000_000_000n;
  const frac = (cycles % 1_000_000_000_000n) / 10_000_000_000n;
  return `${whole}.${frac.toString().padStart(2, "0")}T`;
}

function CyclesWatch() {
  const [line, setLine] = useState("");
  useEffect(() => {
    let stop = false;
    void (async () => {
      try {
        const { router, market, ledger, social } = await actors();
        const allowed = Boolean(await router.am_operator());
        if (!allowed || stop) return;
        const rows: { name: string; cycles: bigint }[] = [];
        const reg = (await router.registry()) as { cycles?: unknown };
        rows.push({ name: "router", cycles: asCycles(reg.cycles) });
        const marketUsage = (await market.usage()) as { cycles?: unknown };
        rows.push({ name: "market", cycles: asCycles(marketUsage.cycles) });
        const ledgerUsage = (await ledger.usage()) as { cycles?: unknown };
        rows.push({ name: "ledger", cycles: asCycles(ledgerUsage.cycles) });
        if (social?.usage) {
          const socialUsage = (await social.usage()) as { cycles?: unknown };
          rows.push({ name: "social", cycles: asCycles(socialUsage.cycles) });
        }
        const low = rows.filter((row) => row.cycles < CYCLES_WARN);
        if (!stop && low.length) setLine(low.map((row) => `${row.name} ${formatCycles(row.cycles)}`).join(" · "));
      } catch {
        /* anonymous visitors and non-operators see nothing */
      }
    })();
    return () => {
      stop = true;
    };
  }, []);
  if (!line) return null;
  return (
    <p className="border-b border-line bg-pill px-4 py-2 text-xs text-ink" data-testid="cycles-warn">
      Operator: top up before 1T. {line}
    </p>
  );
}

function Topics() {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-[980px] px-4 py-6 lg:px-8">
      <h1 className="text-2xl font-medium tracking-tight">{t("topics")}</h1>
      <p className="mt-1 text-sm text-secondary">{t("topicsLead")}</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TOPICS.filter((topic) => topic.id !== "all").map((topic) => (
          <a key={topic.id} href={`/?topic=${topic.id}&fy=0`} className="surface p-4 transition hover:border-secondary" onClick={(event) => { event.preventDefault(); go(`/?topic=${topic.id}&fy=0`); }}>
            <h2 className="font-medium"><TopicName id={topic.id} /></h2>
            <p className="mt-1 text-sm text-secondary"><TopicBlurb id={topic.id} /></p>
          </a>
        ))}
      </div>
    </div>
  );
}

function Board() {
  const { t } = useI18n();
  return (
    <div className="mx-auto max-w-[860px] px-4 py-6 lg:px-8">
      <h1 className="text-2xl font-medium tracking-tight">{t("leaderboard")}</h1>
      <p className="mt-1 text-sm text-secondary">{t("boardEmpty")}</p>
    </div>
  );
}

function HandleEditor({ user, onSaved }: { user: ShellUser; onSaved: (next: ShellUser) => void }) {
  const { t } = useI18n();
  const [handle, setHandle] = useState(user.username);
  const [error, setError] = useState("");
  return (
    <form className="surface mt-4 p-4" onSubmit={(event) => {
      event.preventDefault();
      void (async () => {
        setError("");
        try {
          const result = await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ handle }) });
          const body = await result.json() as { error?: string };
          if (!result.ok) throw new Error(body.error || "Could not save");
          onSaved({ ...user, username: handle });
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "Could not save");
        }
      })();
    }}>
      <label className="block text-sm text-secondary">
        {t("handle")}
        <input value={handle} onChange={(event) => setHandle(event.target.value)} className="field mt-1" maxLength={20} />
      </label>
      {error && <p className="mt-2 text-sm text-no">{error}</p>}
      <button type="submit" className="btn-primary mt-3 h-9 px-4 text-sm">{t("saveName")}</button>
    </form>
  );
}

function needsName(name: string, principal: string) {
  return name.includes("…") || name === principal || name === principal.slice(0, 8);
}

function NamePrompt({ user, onSaved, onSkip }: { user: ShellUser; onSaved: (next: ShellUser) => void; onSkip: () => void }) {
  const { t } = useI18n();
  const [display, setDisplay] = useState("");
  const [handle, setHandle] = useState("");
  const [error, setError] = useState("");
  async function save() {
    setError("");
    try {
      const { ledger, market } = await actors();
      if (display.trim()) {
        const named = (await ledger.set_name(display.trim())) as { Err?: string };
        if (named?.Err) throw new Error(named.Err);
        await market.rename_mine(display.trim());
      }
      const chosen = handle.trim() || display.trim().replace(/\s+/g, "");
      if (chosen && ledger.set_handle) {
        const handled = (await ledger.set_handle(chosen)) as { Err?: string };
        if (handled?.Err) throw new Error(handled.Err);
      }
      const name = display.trim() || user.name;
      onSaved({ ...user, name, username: chosen || user.username });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save");
    }
  }
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center">
      <button type="button" className="absolute inset-0 scrim" aria-label={t("skip")} onClick={onSkip} />
      <div className="surface relative w-full max-w-md p-5">
        <h2 className="text-xl font-medium">{t("chooseName")}</h2>
        <p className="mt-2 text-sm text-secondary">{t("chooseNameBody")}</p>
        <label className="mt-4 block text-sm text-secondary">
          {t("displayName")}
          <input value={display} onChange={(event) => setDisplay(event.target.value)} className="field mt-1" maxLength={32} />
        </label>
        <label className="mt-3 block text-sm text-secondary">
          {t("handle")}
          <input value={handle} onChange={(event) => setHandle(event.target.value)} className="field mt-1" maxLength={20} />
        </label>
        {error && <p className="mt-3 text-sm text-no">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" className="btn-primary h-10 flex-1" onClick={() => void save()}>{t("saveName")}</button>
          <button type="button" className="btn h-10 border border-line bg-card px-4" onClick={onSkip}>{t("skip")}</button>
        </div>
      </div>
    </div>
  );
}

function App() {
  const path = usePathname();
  const revision = useRevision();
  const [user, setUser] = useState<ShellUser | null>(null);
  const [ready, setReady] = useState(false);
  const [askName, setAskName] = useState(false);
  const userRef = useRef<ShellUser | null>(null);
  userRef.current = user;
  useEffect(() => {
    void preloadAuthClient();
  }, []);
  useEffect(() => {
    let stop = false;
    void restoreIdentity().then(async () => {
      const who = currentIdentity();
      if (!who) {
        if (!stop) {
          setUser(null);
          setReady(true);
        }
        return;
      }
      const principal = who.getPrincipal().toText();
      const current = userRef.current;
      const { ledger } = await actors();
      if (current?.id === principal) {
        const balance = Number(await ledger.my_balance());
        if (!stop) setUser((row) => (row ? { ...row, balance } : row));
        return;
      }
      const balance = Number(await ledger.open_account());
      const name = String(await ledger.name_of(who.getPrincipal()));
      let handle = name;
      try {
        handle = String(await ledger.handle_of(who.getPrincipal()));
      } catch {
        handle = name;
      }
      if (stop) return;
      setUser({ id: principal, username: handle, name, balance, avatarColor: avatarColorForKey(principal), unread: 0 });
      const skipped = localStorage.getItem("tpg-name-skipped") === principal;
      setAskName(needsName(name, principal) && !skipped);
      setReady(true);
    });
    return () => {
      stop = true;
    };
  }, [path, revision]);
  if (!ids.router || !ids.market || !ids.ledger) {
    return <p className="px-8 py-10 text-sm">Canister ids are missing. Run scripts/dfx-deploy.sh so the frontend build receives them.</p>;
  }
  return (
    <Shell user={user}>
      {user && <CyclesWatch />}
      {askName && user && <NamePrompt user={user} onSaved={(next) => { setUser(next); setAskName(false); }} onSkip={() => { localStorage.setItem("tpg-name-skipped", user.id); setAskName(false); }} />}
      {!ready ? (
        <p className="px-8 py-10 text-sm text-secondary">Loading the replica…</p>
      ) : path.startsWith("/market/") ? (
        <MarketPage slug={decodeURIComponent(path.slice("/market/".length))} user={user} />
      ) : path === "/portfolio" ? (
        user ? <Portfolio user={user} /> : <SignIn />
      ) : path === "/create" ? (
        <div className="mx-auto max-w-3xl px-4 py-6">{user ? <CreateForm balance={user.balance} /> : <SignIn />}</div>
      ) : path === "/topics" || path.startsWith("/topics/") ? (
        <Topics />
      ) : path === "/leaderboard" ? (
        <Board />
      ) : path === "/notifications" ? (
        user ? <Notes /> : <SignIn />
      ) : path === "/signin" || path === "/signup" || path === "/login" || (path === "/settings" && !user) ? (
        user ? <SignedInRedirect /> : <SignIn />
      ) : path === "/settings" && user ? (
        <div className="mx-auto max-w-xl px-4 py-6">
          <SettingsForm prefs={{ name: user.name, bio: "", avatarColor: user.avatarColor, notifyTrades: true, notifyMoves: true, notifyResolutions: true, notifySocial: false }} apiKey={null} />
          <HandleEditor user={user} onSaved={setUser} />
        </div>
      ) : (
        <Home user={user} />
      )}
    </Shell>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
