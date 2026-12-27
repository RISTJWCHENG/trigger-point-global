import { useEffect, useState } from "react";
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
import { chartHistory } from "@/lib/chart-history";
import { binarySpark } from "@/lib/sparkline";
import { TOPICS } from "@/lib/constants";
import { parseBuyReceipt } from "@/lib/trade-receipt";
import type { MarketCard as Card, MarketDetail, PortfolioData } from "@/lib/types";
import { encodeIndependentSide } from "@/lib/independent";
import { SCALAR_HIGH_ID, SCALAR_LOW_ID, scalarBoundsFromAnswers, scalarLongProb } from "@/lib/scalar";
import { useI18n } from "@/components/lang";
import { TopicBlurb, TopicName } from "@/components/topic-name";
import { go, usePathname, useRevision, useSearchParams } from "../shims/navigation";
import { anonymousActors, actors, currentIdentity, localDemoAllowed, restoreIdentity, signInDemo, signInInternetIdentity, signOut, ids } from "./agent";
import "@/app/globals.css";

document.documentElement.style.setProperty("--font-inter", "Inter");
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

function visibleAnswers(answers: { id: string; text: string; probability: number; pool: number; votes: number }[]) {
  return answers.filter((answer) => answer.id !== SCALAR_LOW_ID && answer.id !== SCALAR_HIGH_ID);
}

function scalarFrom(row: Record<string, unknown>, answers: { id: string; text: string; probability: number; pool: number }[] = []) {
  if (text(row.kind).toUpperCase() !== "SCALAR") return null;
  const stored = scalarBoundsFromAnswers(answers);
  if (stored) return { ...stored, estimate: Number(row.probability ?? 0) };
  return { low: Number(row.yes ?? 0), high: Number(row.no ?? 1), estimate: Number(row.probability ?? 0), unit: "%", label: "Value" };
}

function toCard(row: Record<string, unknown>, shard = ids.market): Card {
  const resolution = opt(row.resolution);
  return {
    slug: text(row.slug),
    question: text(row.question),
    type: (text(row.kind) || "BINARY").toUpperCase() as Card["type"],
    topic: text(row.topic),
    probability: Number(row.probability ?? 0),
    volume: Number(row.volume ?? 0),
    traders: num(row.traders),
    closeAt: new Date(num(row.close_at_ms)).toISOString(),
    createdAt: new Date(num(row.created_at_ms) || Date.now()).toISOString(),
    resolution: typeof resolution === "string" ? resolution : null,
    resolutionProb: null,
    creator: { username: text(row.creator_name) || text(row.creator) || "desk", name: text(row.creator_name) || text(row.creator) || "Desk", avatarColor: "#3d4f63" },
    answers: [],
    change24h: null,
    spark: [],
    scalar: scalarFrom(row),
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
  if (url.startsWith("/api/search/save") && method === "POST") {
    const label = text(body.label).slice(0, 80);
    const query = text(body.query).slice(0, 500);
    if (!label || !query) return Response.json({ error: "Name the search" }, { status: 400 });
    const next = [{ id: String(Date.now()), label, query }, ...readSaved().filter((row) => row.query !== query)].slice(0, 12);
    localStorage.setItem("tpg-saved", JSON.stringify(next));
    return Response.json({ ok: true });
  }
  if (url.startsWith("/api/search/recent")) return Response.json({ ok: true });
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
    const outcome = text(body.outcome) || text(body.answerId) || "YES";
    const raw = ok((await market.place_limit(slug, outcome, Number(body.amount), Number(body.limitProb), idem)) as { Ok?: string; Err?: string }) as string;
    const [status, remaining, probability] = raw.split("|");
    return Response.json({ status, remaining: Number(remaining), probability: Number(probability) });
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
  const [error, setError] = useState("");
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <h1 className="text-2xl font-medium">{t("signIn")}</h1>
      <p className="mt-2 text-sm text-secondary">{t("iiLead")}</p>
      {error && <p className="mt-3 text-sm text-no">{error}</p>}
      <div className="mt-5 flex flex-col gap-2">
        <button
          type="button"
          className="btn-primary h-11"
          onClick={() => void signInInternetIdentity().then(() => go("/")).catch((reason: Error) => setError(reason.message))}
        >
          {t("signInII")}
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

function whoText(value: unknown) {
  if (typeof value === "string") return value;
  if (value && typeof (value as { toText?: () => string }).toText === "function") return (value as { toText: () => string }).toText();
  return "";
}

function Home({ user }: { user: ShellUser | null }) {
  const [params] = useSearchParams();
  const query = queryFrom(params);
  const revision = useRevision();
  const [cards, setCards] = useState<Card[]>([]);
  const [leaders, setLeaders] = useState<{ name: string; amount: number }[]>([]);
  const [savedSearches, setSavedSearches] = useState(readSaved);
  const [loaded, setLoaded] = useState(false);
  const [shards, setShards] = useState(0);
  const [alert, setAlert] = useState("");
  useEffect(() => {
    setSavedSearches(readSaved());
  }, [revision]);
  useEffect(() => {
    let stop = false;
    void (async () => {
      const { router, market, ledger } = await anonymousActors();
      const reg = (await router.registry()) as { market_shards: unknown[]; alert: string };
      if (stop) return;
      setShards(reg.market_shards.length);
      setAlert(reg.alert || "");
      const numOr = (value: string) => (value ? Number(value) : -1);
      const closing = query.closing === "24h" ? 86_400_000 : query.closing === "7d" ? 7 * 86_400_000 : query.closing === "30d" ? 30 * 86_400_000 : 0;
      const listed = (await market.list_markets(0, 20)) as Record<string, unknown>[];
      const hits = (await router.search_feed(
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
      )) as Record<string, unknown>[];
      const full = new Map(listed.map((row) => [text(row.slug), row]));
      const source = hits.length ? hits : listed;
      const next: Card[] = [];
      for (const row of source) {
        const extra = full.get(text(row.slug));
        const kind = text(row.kind) || text(extra?.kind) || "BINARY";
        next.push(toCard({
          ...row,
          ...(extra || {}),
          traders: extra?.traders ?? row.traders,
          volume: extra?.volume ?? row.volume,
          probability: extra?.probability ?? row.probability,
          creator_name: extra?.creator_name || row.creator_name || row.creator,
          kind,
          close_at_ms: extra?.close_at_ms ?? row.close_at_ms,
          created_at_ms: extra?.created_at_ms ?? row.created_at_ms,
        }));
      }
      if (stop) return;
      setCards(next);
      setLoaded(true);
      for (const card of next) {
        if (stop || card.type === "POLL") continue;
        try {
          const act = (await market.activity(card.slug)) as { answers?: Record<string, unknown>[]; points?: { t: bigint; p: number }[] };
          const points = (act.points || []).map((point) => ({ t: num(point.t), p: Number(point.p) }));
          const spark = card.type === "BINARY" ? binarySpark(points, card.probability) : card.spark;
          const answers = visibleAnswers((act.answers || []).map((answer) => ({
            id: text(answer.id),
            text: text(answer.text),
            probability: Number(answer.probability),
            pool: Number(answer.pool),
            votes: 0,
          })));
          if (card.type === "BINARY") {
            if (!stop) setCards((current) => current.map((item) => item.slug === card.slug ? { ...item, spark } : item));
            continue;
          }
          if (card.type === "SCALAR") {
            const scalar = scalarFrom({ ...row, ...(extra || {}), kind: "SCALAR" }, (act.answers || []).map((answer) => ({
              id: text(answer.id),
              text: text(answer.text),
              probability: Number(answer.probability),
              pool: Number(answer.pool),
            })));
            if (!stop) setCards((current) => current.map((item) => item.slug === card.slug ? { ...item, scalar } : item));
            continue;
          }
          if (!answers.length || stop) continue;
          const leader = [...answers].sort((a, b) => b.probability - a.probability)[0];
          setCards((current) => current.map((item) => item.slug === card.slug ? { ...item, answers, probability: leader?.probability ?? item.probability } : item));
        } catch {
          /* the card already shows the market record */
        }
      }
      const totals = new Map<string, number>();
      for (const row of listed) {
        if (stop || Number(row.volume) <= 0) continue;
        try {
          const act = (await market.activity(text(row.slug))) as { trades?: Record<string, unknown>[] };
          for (const trade of act.trades || []) {
            if (text(trade.side) !== "BUY") continue;
            const who = whoText(trade.user);
            if (!who) continue;
            totals.set(who, (totals.get(who) || 0) + Number(trade.amount));
          }
        } catch {
          /* an older shard may not expose activity */
        }
      }
      const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      const named = [];
      for (const [principal, amount] of ranked) {
        let name = principal.slice(0, 11);
        try {
          const { Principal } = await import("@dfinity/principal");
          name = String(await ledger.name_of(Principal.fromText(principal)));
        } catch {
          /* keep the short id */
        }
        named.push({ name, amount });
      }
      if (!stop) setLeaders(named);
    })().catch(() => undefined).finally(() => { if (!stop) setLoaded(true); });
    return () => {
      stop = true;
    };
  }, [query.q, query.topic, query.topics, query.status, query.type, query.types, query.creator, query.pmin, query.pmax, query.vmin, query.lmin, query.closing]);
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

function MarketPage({ slug }: { slug: string }) {
  const [market, setMarket] = useState<MarketDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const revision = useRevision();
  useEffect(() => {
    void anonymousActors().then(async ({ market: actor }) => {
      const row = (await actor.get_market(slug)) as [] | [Record<string, unknown>];
      if (!row[0]) {
        setMissing(true);
        setMarket(null);
        return;
      }
      setMissing(false);
      if (row[0]) {
        const tail = (await actor.activity(slug)) as { kind?: string; answers?: Record<string, unknown>[]; points?: { t: bigint; p: number }[]; trades?: Record<string, unknown>[]; orders?: Record<string, unknown>[] };
        const detail = toDetail({ ...row[0], kind: tail.kind });
        const rawAnswers = (tail.answers || []).map((answer) => ({ id: text(answer.id), text: text(answer.text), probability: Number(answer.probability), pool: Number(answer.pool), votes: 0 }));
        detail.answers = visibleAnswers(rawAnswers);
        detail.scalar = scalarFrom({ ...row[0], kind: tail.kind }, rawAnswers);
        if (detail.type === "SCALAR" && detail.scalar) {
          detail.p = scalarLongProb(detail.scalar.estimate, detail.scalar.low, detail.scalar.high);
        }
        const me = currentIdentity()?.getPrincipal().toText() || "";
        const books = ((tail as { books?: Record<string, unknown>[] }).books || []).filter((book) => whoText(book.user) === me && Number(book.shares) > 1e-8);
        if (detail.type === "BINARY" || detail.type === "SCALAR") {
          const yes = books.find((book) => text(book.side) === "YES");
          const no = books.find((book) => text(book.side) === "NO");
          const shareYes = ((row[0].shares_yes as { user?: unknown; amount?: number }[]) || []).find((share) => whoText(share.user) === me);
          const shareNo = ((row[0].shares_no as { user?: unknown; amount?: number }[]) || []).find((share) => whoText(share.user) === me);
          const sharesYes = Number(yes?.shares ?? shareYes?.amount ?? 0);
          const sharesNo = Number(no?.shares ?? shareNo?.amount ?? 0);
          detail.holdings = [{
            answerId: "",
            sharesYes,
            sharesNo,
            shares: sharesYes + sharesNo,
            costBasisYes: Number(yes?.invested ?? 0),
            costBasisNo: Number(no?.invested ?? 0),
            invested: Number(yes?.invested ?? 0) + Number(no?.invested ?? 0),
          }];
        } else if (detail.type === "INDEPENDENT") {
          detail.holdings = detail.answers.map((answer) => {
            const yes = books.find((book) => text(book.side) === `${answer.id}:YES`);
            const no = books.find((book) => text(book.side) === `${answer.id}:NO`);
            return {
              answerId: answer.id,
              sharesYes: Number(yes?.shares ?? 0),
              sharesNo: Number(no?.shares ?? 0),
              shares: Number(yes?.shares ?? 0) + Number(no?.shares ?? 0),
              costBasisYes: Number(yes?.invested ?? 0),
              costBasisNo: Number(no?.invested ?? 0),
              invested: Number(yes?.invested ?? 0) + Number(no?.invested ?? 0),
            };
          });
        } else {
          detail.holdings = books.map((book) => ({
            answerId: text(book.side),
            sharesYes: Number(book.shares),
            sharesNo: 0,
            shares: Number(book.shares),
            costBasisYes: Number(book.invested),
            costBasisNo: 0,
            invested: Number(book.invested),
          }));
        }
        detail.trades = (tail.trades || []).map((trade) => ({
          id: text(trade.id),
          user: { username: text(trade.name) || "trader", name: text(trade.name) || "Trader", avatarColor: "#3d4f63" },
          outcome: text(trade.outcome),
          side: text(trade.side),
          amount: Number(trade.amount),
          shares: Number(trade.shares),
          probBefore: Number(trade.before),
          probAfter: Number(trade.after),
          createdAt: new Date(Number(trade.at)).toISOString(),
        }));
        detail.points = chartHistory({
          type: detail.type,
          ante: detail.ante,
          p: detail.p,
          createdAt: Date.parse(detail.createdAt),
          probability: detail.probability,
          answers: detail.answers,
          trades: detail.trades.map((trade) => ({ at: Date.parse(trade.createdAt), outcome: trade.outcome, side: trade.side, amount: trade.amount, shares: trade.shares })),
        });
        detail.limitOrders = (tail.orders || []).filter((order) => text(order.status) === "OPEN").map((order) => ({
          id: text(order.id),
          user: { username: "trader", name: "Trader", avatarColor: "#3d4f63" },
          outcome: text(order.outcome),
          limitProb: Number(order.limit_prob),
          remaining: Number(order.remaining),
          mine: false,
        }));
        const social = (await anonymousActors()).social;
        if (social) {
          const rows = (await social.list_comments(slug)) as Record<string, unknown>[];
          const me = currentIdentity()?.getPrincipal().toText() || "";
          const nodes = rows.map((item) => ({
            id: text(item.id),
            body: text(item.body),
            createdAt: new Date(Number(item.at)).toISOString(),
            editedAt: null,
            deleted: false,
            likes: 0,
            liked: false,
            mine: text(item.author) === me,
            user: { username: text(item.author).slice(0, 11), name: text(item.author).slice(0, 11), avatarColor: "#3d4f63" },
            badge: null,
            tradeNote: null,
            replies: [] as never[],
            parent: text(item.parent),
          }));
          const byId = new Map(nodes.map((node) => [node.id, node]));
          const roots = [];
          for (const node of nodes) {
            const parent = node.parent ? byId.get(node.parent) : undefined;
            if (parent) parent.replies.push(node);
            else roots.push(node);
          }
          detail.comments = roots;
          if (detail.answers.length) {
            const tally = (await social.poll_tally(slug, detail.answers.map((answer) => answer.id))) as [string, number][];
            for (const [id, votes] of tally) {
              const answer = detail.answers.find((item) => item.id === id);
              if (answer) answer.votes = Number(votes);
            }
          }
        }
        setMarket(detail);
      }
    });
    if (currentIdentity()) {
      void actors().then(async ({ ledger }) => setBalance(Number(await ledger.my_balance())));
    }
  }, [slug, revision]);
  if (missing) return <p className="px-8 py-10 text-sm text-secondary">This market is not on the replica.</p>;
  if (!market) return <p className="px-8 py-10 text-sm text-secondary">Loading market…</p>;
  const user = currentIdentity()
    ? { id: currentIdentity()!.getPrincipal().toText(), username: "you", name: "You", balance: balance ?? 0, avatarColor: "#3d4f63", unread: 0 }
    : null;
  const side = new URLSearchParams(window.location.search).get("side");
  const initialOutcome = side === "YES" || side === "NO" ? side : undefined;
  return <MarketView market={market} user={user} initialOutcome={initialOutcome} />;
}

function Portfolio({ user }: { user: ShellUser }) {
  const [positions, setPositions] = useState<PortfolioData["positions"]>([]);
  useEffect(() => {
    void actors().then(async ({ market }) => {
      const rows = (await market.my_positions()) as Record<string, unknown>[];
      setPositions(rows.map((row) => ({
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
      })));
    });
  }, []);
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
  const [items, setItems] = useState<import("@/lib/types").NotificationView[]>([]);
  const revision = useRevision();
  useEffect(() => {
    void actors().then(async ({ social }) => {
      if (!social) return;
      const rows = (await social.my_notifications()) as Record<string, unknown>[];
      setItems(rows.map((row) => ({
        id: text(row.id),
        type: text(row.kind),
        title: text(row.title),
        body: text(row.body),
        href: text(row.href),
        read: Boolean(row.read),
        createdAt: new Date(Number(row.at)).toISOString(),
      })));
    });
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
  const [user, setUser] = useState<ShellUser | null>(null);
  const [ready, setReady] = useState(false);
  const [askName, setAskName] = useState(false);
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
      const name = String(await ledger.name_of(who.getPrincipal()));
      let handle = name;
      try {
        handle = String(await ledger.handle_of(who.getPrincipal()));
      } catch {
        handle = name;
      }
      setUser({ id: principal, username: handle, name, balance, avatarColor: "#3d4f63", unread: 0 });
      const skipped = localStorage.getItem("tpg-name-skipped") === principal;
      setAskName(needsName(name, principal) && !skipped);
      setReady(true);
    });
  }, [path]);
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
        <MarketPage slug={decodeURIComponent(path.slice("/market/".length))} />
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
      ) : path === "/signin" || path === "/signup" || (path === "/settings" && !user) ? (
        <SignIn />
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
