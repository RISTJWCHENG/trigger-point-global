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
    expect(copy.en[topicCopyKey("culture")]).toBe("Culture");
    expect(copy.en.blurbCulture).toBe("Film, music, games, and the stories everyone talks about.");
    expect(copy.en[topicCopyKey("tech")]).toBe("Tech");
    expect(copy.en[topicCopyKey("crypto")]).toBe("Crypto");
    expect(copy.en.trade).toBe("Trade");
    expect(copy.en.recent).toBe("Recent");
    expect("zh" in copy).toBe(false);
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
