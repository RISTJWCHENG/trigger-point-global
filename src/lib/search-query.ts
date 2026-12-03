export const FILTER_KEYS = ["topic", "status", "type", "creator", "closes", "vol", "prob"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

export type SearchToken = {
  key: FilterKey;
  value: string;
  raw: string;
};

export type ParseError = { raw: string; message: string };

export type ParsedSearch = {
  text: string;
  tokens: SearchToken[];
  errors: ParseError[];
};

export type FeedFilters = {
  text: string;
  topics: string[];
  statuses: Array<"open" | "closed" | "resolved">;
  types: Array<"binary" | "multiple" | "numeric" | "poll">;
  closingDays?: number;
  closeBefore?: number;
  probMin?: number;
  probMax?: number;
  volumeMin?: number;
  liquidityMin?: number;
  creator?: string;
  mine: Array<"saved" | "positions" | "created" | "followed">;
};

export type SearchableMarket = {
  id: string;
  topic: string;
  type: string;
  probability: number;
  volume: number;
  liquidity: number;
  closeAt: number;
  resolution: string | null;
  creatorUsername: string;
  creatorId: string;
  haystack: string;
};

const STATUSES = new Set(["open", "closed", "resolved", "all"]);
const TYPES = new Set(["binary", "multiple", "numeric", "poll", "all"]);
const MINE = new Set(["saved", "positions", "created", "followed"]);

export function parseSearchQuery(input: string): ParsedSearch {
  const tokens: SearchToken[] = [];
  const errors: ParseError[] = [];
  const words: string[] = [];
  let i = 0;
  const source = input ?? "";
  while (i < source.length) {
    if (/\s/.test(source[i])) {
      i += 1;
      continue;
    }
    const start = i;
    let raw = "";
    let quote: '"' | "'" | null = null;
    while (i < source.length) {
      const ch = source[i];
      if (quote) {
        raw += ch;
        i += 1;
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        raw += ch;
        i += 1;
        continue;
      }
      if (/\s/.test(ch)) break;
      raw += ch;
      i += 1;
    }
    if (quote) {
      errors.push({ raw, message: "Unclosed quote" });
      words.push(raw);
      continue;
    }
    const token = readToken(raw);
    if (token === "text") words.push(raw);
    else if ("error" in token) errors.push({ raw: raw.slice(start ? 0 : 0), message: token.error }), words.push(raw);
    else tokens.push(token);
    void start;
  }
  return { text: words.join(" ").trim(), tokens, errors };
}

function readToken(raw: string): SearchToken | { error: string } | "text" {
  const match = raw.match(/^([a-z]+):(.*)$/i);
  if (!match) return "text";
  const key = match[1].toLowerCase();
  if (!FILTER_KEYS.includes(key as FilterKey)) return { error: `Unknown filter ${key}` };
  let value = match[2].trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  if (!value) return { error: `${key} needs a value` };
  const checked = validate(key as FilterKey, value);
  if (checked) return { error: checked };
  return { key: key as FilterKey, value, raw };
}

function validate(key: FilterKey, value: string): string | null {
  if (key === "status" && !STATUSES.has(value)) return "Status must be open, closed, resolved, or all";
  if (key === "type" && !TYPES.has(value)) return "Unknown market type";
  if (key === "closes" && !/^<\d+d$/.test(value) && !/^<\d{4}-\d{2}-\d{2}$/.test(value)) return "Use closes:<30d or closes:<2027-06-01";
  if ((key === "vol" || key === "prob") && !/^[<>]\d+(\.\d+)?$/.test(value)) return `${key} needs > or < and a number`;
  if (key === "creator" && !/^@?[a-z0-9_]{2,20}$/i.test(value)) return "Creator should be @username";
  if (key === "topic" && !/^[a-z0-9-]{2,32}$/i.test(value)) return "Unknown topic shape";
  return null;
}

export function suggestTokens(partial: string): { label: string; insert: string }[] {
  const word = partial.trim().toLowerCase();
  const catalog: { label: string; insert: string }[] = [
    { label: "topic:", insert: "topic:" },
    { label: "status:open", insert: "status:open" },
    { label: "status:closed", insert: "status:closed" },
    { label: "status:resolved", insert: "status:resolved" },
    { label: "type:binary", insert: "type:binary" },
    { label: "type:multiple", insert: "type:multiple" },
    { label: "type:numeric", insert: "type:numeric" },
    { label: "type:poll", insert: "type:poll" },
    { label: "creator:@", insert: "creator:@" },
    { label: "closes:<24h", insert: "closes:<1d" },
    { label: "closes:<7d", insert: "closes:<7d" },
    { label: "closes:<30d", insert: "closes:<30d" },
    { label: "vol:>1000", insert: "vol:>1000" },
    { label: "prob:>60", insert: "prob:>60" },
    { label: "prob:<40", insert: "prob:<40" },
  ];
  if (!word) return catalog.slice(0, 6);
  return catalog.filter((item) => item.label.startsWith(word) || item.insert.startsWith(word)).slice(0, 8);
}

export function emptyFilters(text = ""): FeedFilters {
  return { text, topics: [], statuses: [], types: [], mine: [] };
}

export function tokensToFilters(text: string, tokens: SearchToken[], base?: FeedFilters): FeedFilters {
  const filters = base ? { ...base, topics: [...base.topics], statuses: [...base.statuses], types: [...base.types], mine: [...base.mine], text } : emptyFilters(text);
  for (const token of tokens) applyToken(filters, token);
  return filters;
}

function applyToken(filters: FeedFilters, token: SearchToken) {
  if (token.key === "topic" && token.value !== "all" && !filters.topics.includes(token.value)) filters.topics.push(token.value);
  if (token.key === "status" && token.value !== "all" && !filters.statuses.includes(token.value as FeedFilters["statuses"][number])) {
    filters.statuses.push(token.value as FeedFilters["statuses"][number]);
  }
  if (token.key === "type" && token.value !== "all" && !filters.types.includes(token.value as FeedFilters["types"][number])) {
    filters.types.push(token.value as FeedFilters["types"][number]);
  }
  if (token.key === "creator") filters.creator = token.value.replace(/^@/, "").toLowerCase();
  if (token.key === "closes") {
    if (token.value.startsWith("<") && token.value.endsWith("d")) filters.closingDays = Number(token.value.slice(1, -1));
    else if (/^<\d{4}-\d{2}-\d{2}$/.test(token.value)) filters.closeBefore = Date.parse(`${token.value.slice(1)}T23:59:59.000Z`);
  }
  if (token.key === "vol" && token.value.startsWith(">")) filters.volumeMin = Number(token.value.slice(1));
  if (token.key === "prob") {
    const bound = Number(token.value.slice(1)) / 100;
    if (token.value.startsWith(">")) filters.probMin = bound;
    if (token.value.startsWith("<")) filters.probMax = bound;
  }
}

export function filtersFromParams(params: URLSearchParams): FeedFilters {
  const parsed = parseSearchQuery(params.get("q") ?? "");
  const filters = tokensToFilters(parsed.text, parsed.tokens);
  const topics = [params.get("topic") ?? "", ...(params.get("topics") ?? "").split(",")]
    .map((item) => item.trim())
    .filter((item) => item && item !== "all");
  for (const topic of topics) if (!filters.topics.includes(topic)) filters.topics.push(topic);
  const statuses = (params.get("status") ?? "").split(",").map((item) => item.trim()).filter((item) => item && item !== "all");
  for (const status of statuses) {
    if (STATUSES.has(status) && !filters.statuses.includes(status as FeedFilters["statuses"][number])) {
      filters.statuses.push(status as FeedFilters["statuses"][number]);
    }
  }
  const types = [params.get("type") ?? "", ...(params.get("types") ?? "").split(",")]
    .map((item) => item.trim())
    .filter((item) => item && item !== "all");
  for (const type of types) {
    if (TYPES.has(type) && !filters.types.includes(type as FeedFilters["types"][number])) filters.types.push(type as FeedFilters["types"][number]);
  }
  if (params.get("closing") === "24h") filters.closingDays = filters.closingDays ?? 1;
  if (params.get("closing") === "7d") filters.closingDays = filters.closingDays ?? 7;
  if (params.get("closing") === "30d") filters.closingDays = filters.closingDays ?? 30;
  const before = params.get("closeBefore");
  if (before) {
    const time = Date.parse(before);
    if (!Number.isNaN(time)) filters.closeBefore = time;
  }
  const pmin = Number(params.get("pmin"));
  const pmax = Number(params.get("pmax"));
  if (params.get("pmin") && Number.isFinite(pmin)) filters.probMin = pmin / 100;
  if (params.get("pmax") && Number.isFinite(pmax)) filters.probMax = pmax / 100;
  const vmin = Number(params.get("vmin"));
  const lmin = Number(params.get("lmin"));
  if (params.get("vmin") && Number.isFinite(vmin)) filters.volumeMin = vmin;
  if (params.get("lmin") && Number.isFinite(lmin)) filters.liquidityMin = lmin;
  const creator = params.get("creator");
  if (creator) filters.creator = creator.replace(/^@/, "").toLowerCase();
  for (const item of (params.get("mine") ?? "").split(",")) {
    const name = item.trim();
    if (MINE.has(name) && !filters.mine.includes(name as FeedFilters["mine"][number])) filters.mine.push(name as FeedFilters["mine"][number]);
  }
  return filters;
}

export function filtersToParams(filters: FeedFilters, extras?: { sort?: string; fy?: string; saved?: string; view?: string; more?: string }): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.text) params.set("q", filters.text);
  if (filters.topics.length === 1) params.set("topic", filters.topics[0]);
  if (filters.topics.length > 1) params.set("topics", filters.topics.join(","));
  if (filters.statuses.length) params.set("status", filters.statuses.join(","));
  if (filters.types.length === 1) params.set("type", filters.types[0]);
  if (filters.types.length > 1) params.set("types", filters.types.join(","));
  if (filters.closingDays === 1) params.set("closing", "24h");
  else if (filters.closingDays === 7) params.set("closing", "7d");
  else if (filters.closingDays === 30) params.set("closing", "30d");
  else if (filters.closingDays) params.set("closing", `${filters.closingDays}d`);
  if (filters.closeBefore) params.set("closeBefore", new Date(filters.closeBefore).toISOString());
  if (filters.probMin !== undefined) params.set("pmin", String(Math.round(filters.probMin * 100)));
  if (filters.probMax !== undefined) params.set("pmax", String(Math.round(filters.probMax * 100)));
  if (filters.volumeMin !== undefined) params.set("vmin", String(filters.volumeMin));
  if (filters.liquidityMin !== undefined) params.set("lmin", String(filters.liquidityMin));
  if (filters.creator) params.set("creator", filters.creator);
  if (filters.mine.length) params.set("mine", filters.mine.join(","));
  if (extras?.sort && extras.sort !== "trending") params.set("sort", extras.sort);
  if (extras?.fy) params.set("fy", extras.fy);
  if (extras?.saved === "1") params.set("saved", "1");
  if (extras?.view && extras.view !== "list") params.set("view", extras.view);
  if (extras?.more) params.set("more", extras.more);
  return params;
}

export function chipsFor(filters: FeedFilters): SearchToken[] {
  const tokens: SearchToken[] = [];
  for (const topic of filters.topics) tokens.push({ key: "topic", value: topic, raw: `topic:${topic}` });
  for (const status of filters.statuses) tokens.push({ key: "status", value: status, raw: `status:${status}` });
  for (const type of filters.types) tokens.push({ key: "type", value: type, raw: `type:${type}` });
  if (filters.creator) tokens.push({ key: "creator", value: `@${filters.creator}`, raw: `creator:@${filters.creator}` });
  if (filters.closingDays) tokens.push({ key: "closes", value: `<${filters.closingDays}d`, raw: `closes:<${filters.closingDays}d` });
  if (filters.closeBefore) tokens.push({ key: "closes", value: `<${new Date(filters.closeBefore).toISOString().slice(0, 10)}`, raw: `closes:<${new Date(filters.closeBefore).toISOString().slice(0, 10)}` });
  if (filters.volumeMin !== undefined) tokens.push({ key: "vol", value: `>${filters.volumeMin}`, raw: `vol:>${filters.volumeMin}` });
  if (filters.probMin !== undefined) tokens.push({ key: "prob", value: `>${Math.round(filters.probMin * 100)}`, raw: `prob:>${Math.round(filters.probMin * 100)}` });
  if (filters.probMax !== undefined) tokens.push({ key: "prob", value: `<${Math.round(filters.probMax * 100)}`, raw: `prob:<${Math.round(filters.probMax * 100)}` });
  if (filters.liquidityMin !== undefined) tokens.push({ key: "vol", value: `liq>${filters.liquidityMin}`, raw: `lmin:${filters.liquidityMin}` });
  return tokens;
}

export function withoutChip(filters: FeedFilters, raw: string): FeedFilters {
  const next: FeedFilters = {
    ...filters,
    topics: [...filters.topics],
    statuses: [...filters.statuses],
    types: [...filters.types],
    mine: [...filters.mine],
  };
  if (raw.startsWith("topic:")) next.topics = next.topics.filter((item) => `topic:${item}` !== raw);
  if (raw.startsWith("status:")) next.statuses = next.statuses.filter((item) => `status:${item}` !== raw);
  if (raw.startsWith("type:")) next.types = next.types.filter((item) => `type:${item}` !== raw);
  if (raw.startsWith("creator:")) next.creator = undefined;
  if (raw.startsWith("closes:")) {
    next.closingDays = undefined;
    next.closeBefore = undefined;
  }
  if (raw.startsWith("vol:>")) next.volumeMin = undefined;
  if (raw.startsWith("prob:>")) next.probMin = undefined;
  if (raw.startsWith("prob:<")) next.probMax = undefined;
  if (raw.startsWith("lmin:")) next.liquidityMin = undefined;
  if (raw.startsWith("mine:")) next.mine = next.mine.filter((item) => `mine:${item}` !== raw);
  return next;
}

export type MineContext = {
  saved: Set<string>;
  positions: Set<string>;
  created: Set<string>;
  followedTopics: Set<string>;
  now?: number;
};

export function marketMatches(market: SearchableMarket, filters: FeedFilters, mine: MineContext): boolean {
  const now = mine.now ?? Date.now();
  if (filters.text) {
    const needle = filters.text.toLowerCase();
    if (!market.haystack.includes(needle)) return false;
  }
  if (filters.topics.length) {
    const labels = new Set(filters.topics.map((topic) => topic.toLowerCase()));
    if (!labels.has(market.topic.toLowerCase()) && !filters.topics.includes(topicId(market.topic))) return false;
  }
  if (filters.statuses.length) {
    const phase = market.resolution ? "resolved" : market.closeAt <= now ? "closed" : "open";
    if (!filters.statuses.includes(phase)) return false;
  }
  if (filters.types.length && !filters.types.includes(market.type.toLowerCase() as FeedFilters["types"][number])) return false;
  if (filters.closingDays !== undefined && (market.resolution || market.closeAt > now + filters.closingDays * 86_400_000)) return false;
  if (filters.closeBefore !== undefined && market.closeAt > filters.closeBefore) return false;
  if (filters.probMin !== undefined && market.probability < filters.probMin) return false;
  if (filters.probMax !== undefined && market.probability > filters.probMax) return false;
  if (filters.volumeMin !== undefined && market.volume < filters.volumeMin) return false;
  if (filters.liquidityMin !== undefined && market.liquidity < filters.liquidityMin) return false;
  if (filters.creator && market.creatorUsername.toLowerCase() !== filters.creator) return false;
  if (filters.mine.includes("saved") && !mine.saved.has(market.id)) return false;
  if (filters.mine.includes("positions") && !mine.positions.has(market.id)) return false;
  if (filters.mine.includes("created") && !mine.created.has(market.id)) return false;
  if (filters.mine.includes("followed") && !mine.followedTopics.has(market.topic)) return false;
  return true;
}

const TOPIC_IDS: Record<string, string> = {
  geopolitics: "Geopolitics",
  economics: "Economics",
  ai: "AI",
  tech: "Tech",
  crypto: "Crypto",
  politics: "Politics",
  science: "Science",
  sports: "Sports",
  culture: "Culture",
};

function topicId(label: string) {
  const found = Object.entries(TOPIC_IDS).find(([, name]) => name.toLowerCase() === label.toLowerCase());
  return found?.[0] ?? label.toLowerCase();
}

export function topicLabel(id: string) {
  return TOPIC_IDS[id] ?? id;
}

export function loosenFilters(markets: SearchableMarket[], filters: FeedFilters, mine: MineContext): { key: string; raw: string; extra: number }[] {
  const matched = markets.filter((market) => marketMatches(market, filters, mine)).length;
  const ideas: { key: string; raw: string }[] = [];
  if (filters.statuses.length) ideas.push({ key: "status", raw: `status:${filters.statuses.join(",")}` });
  if (filters.topics.length) ideas.push({ key: "topic", raw: `topic:${filters.topics[0]}` });
  if (filters.types.length) ideas.push({ key: "type", raw: `type:${filters.types.join(",")}` });
  if (filters.closingDays || filters.closeBefore) ideas.push({ key: "closes", raw: "closes" });
  if (filters.probMin !== undefined || filters.probMax !== undefined) ideas.push({ key: "prob", raw: "prob" });
  if (filters.volumeMin !== undefined) ideas.push({ key: "vol", raw: "vol" });
  if (filters.creator) ideas.push({ key: "creator", raw: `creator:@${filters.creator}` });
  if (filters.text) ideas.push({ key: "text", raw: filters.text });
  return ideas
    .map((idea) => {
      const next: FeedFilters = {
        ...filters,
        topics: [...filters.topics],
        statuses: [...filters.statuses],
        types: [...filters.types],
        mine: [...filters.mine],
      };
      if (idea.key === "status") next.statuses = [];
      if (idea.key === "topic") next.topics = [];
      if (idea.key === "type") next.types = [];
      if (idea.key === "closes") {
        next.closingDays = undefined;
        next.closeBefore = undefined;
      }
      if (idea.key === "prob") {
        next.probMin = undefined;
        next.probMax = undefined;
      }
      if (idea.key === "vol") next.volumeMin = undefined;
      if (idea.key === "creator") next.creator = undefined;
      if (idea.key === "text") next.text = "";
      const count = markets.filter((market) => marketMatches(market, next, mine)).length;
      return { ...idea, extra: count - matched };
    })
    .filter((idea) => idea.extra > 0)
    .sort((a, b) => b.extra - a.extra);
}
