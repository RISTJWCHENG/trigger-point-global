import { describe, expect, it } from "vitest";
import { filtersFromParams, loosenFilters, marketMatches, parseSearchQuery, suggestTokens, tokensToFilters, type SearchableMarket } from "./search-query";

const now = Date.parse("2026-12-03T00:00:00.000Z");

function market(patch: Partial<SearchableMarket> = {}): SearchableMarket {
  return {
    id: "m1",
    topic: "AI",
    type: "NUMERIC",
    probability: 0.72,
    volume: 2400,
    liquidity: 400,
    closeAt: now + 10 * 86_400_000,
    resolution: null,
    creatorUsername: "priya",
    creatorId: "usr_priya",
    haystack: "where will the benchmark land priya",
    ...patch,
  };
}

describe("search parser", () => {
  it("splits free text from filter tokens", () => {
    const parsed = parseSearchQuery("benchmark topic:ai status:open type:numeric");
    expect(parsed.text).toBe("benchmark");
    expect(parsed.tokens.map((token) => token.raw)).toEqual(["topic:ai", "status:open", "type:numeric"]);
    expect(parsed.errors).toEqual([]);
  });

  it("reads ranges, quotes, and creator names", () => {
    const parsed = parseSearchQuery('vol:>1000 prob:>60 closes:<30d creator:"@priya"');
    expect(parsed.errors).toEqual([]);
    const filters = tokensToFilters(parsed.text, parsed.tokens);
    expect(filters.volumeMin).toBe(1000);
    expect(filters.probMin).toBeCloseTo(0.6);
    expect(filters.closingDays).toBe(30);
    expect(filters.creator).toBe("priya");
  });

  it("reports unknown keys, bad values, and an unclosed quote", () => {
    expect(parseSearchQuery("mood:calm").errors[0].message).toMatch(/Unknown filter/);
    expect(parseSearchQuery("status:nope").errors[0].message).toMatch(/Status/);
    expect(parseSearchQuery('topic:"ai').errors[0].message).toMatch(/quote/i);
  });

  it("suggests the token the letters point at", () => {
    expect(suggestTokens("vol").map((item) => item.insert)).toContain("vol:>1000");
    expect(suggestTokens("type:n").map((item) => item.insert)).toEqual(["type:numeric"]);
  });
});

describe("filter matching", () => {
  const mine = { saved: new Set<string>(), positions: new Set<string>(), created: new Set<string>(), followedTopics: new Set<string>(), now };

  it("applies tokens and URL params together", () => {
    const params = new URLSearchParams("q=benchmark%20topic:ai&status=open&vmin=1000");
    const filters = filtersFromParams(params);
    expect(marketMatches(market(), filters, mine)).toBe(true);
    expect(marketMatches(market({ topic: "Sports", type: "BINARY" }), filters, mine)).toBe(false);
    expect(marketMatches(market({ volume: 10 }), filters, mine)).toBe(false);
  });

  it("treats a past close as closed and a resolution as resolved", () => {
    const filters = tokensToFilters("", parseSearchQuery("status:closed").tokens);
    expect(marketMatches(market({ closeAt: now - 86_400_000 }), filters, mine)).toBe(true);
    expect(marketMatches(market({ resolution: "YES" }), filters, mine)).toBe(false);
  });

  it("says which filter would bring more markets back", () => {
    const filters = tokensToFilters("", parseSearchQuery("status:open topic:culture").tokens);
    const rows = [market({ id: "a", topic: "Culture" }), market({ id: "b", topic: "AI" })];
    const tips = loosenFilters(rows, filters, mine);
    expect(tips[0].key).toBe("topic");
    expect(tips[0].extra).toBe(1);
  });
});
