import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOPICS } from "./constants";
import { copy, topicCopyKey } from "./i18n";

describe("culture topic", () => {
  it("matches the other single-word topics", () => {
    const culture = TOPICS.find((topic) => topic.id === "culture");
    expect(culture).toEqual({
      id: "culture",
      label: "Culture",
      blurb: "Film, music, games, and the stories everyone talks about.",
    });
    expect(copy.zh[topicCopyKey("culture")]).toBe("文娱");
    expect(copy.zh.blurbCulture).toBe("电影、音乐、游戏，以及大家都在谈的故事。");
    expect(copy.en[topicCopyKey("culture")]).toBe("Culture");
    expect(copy.zh[topicCopyKey("tech")]).toBe("科技");
    expect(copy.zh[topicCopyKey("crypto")]).toBe("加密");
    expect(copy.zh.trade).toBe("交易");
    expect(copy.zh.recent).toBe("最近");
  });

  it("seeds several Culture markets that close in 2027", () => {
    const seed = readFileSync(new URL("./seed.ts", import.meta.url), "utf8");
    const topics = seed.match(/topic: "Culture"/g) ?? [];
    expect(topics.length).toBeGreaterThanOrEqual(3);
    expect(seed).toContain("oscars-picture-2027");
    expect(seed).toContain("top-film-gross-2027");
    expect(seed).toContain("gta-vi-october-2027");
    expect(seed).toContain("netflix-global-h1-2027");
    for (const slug of ["oscars-picture-2027", "top-film-gross-2027", "gta-vi-october-2027", "netflix-global-h1-2027"]) {
      expect(seed).toMatch(new RegExp(`${slug}": "2027-`));
    }
  });
});
