import { describe, expect, it } from "vitest";
import { COMMENT_MAX, marketSlugFromHref, remainingCommentBudget, safeMediaSrc, youtubeId } from "./comment-media";

describe("comment media", () => {
  it("allows http(s) and short data images, and rejects script URLs", () => {
    expect(safeMediaSrc("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(safeMediaSrc("javascript:alert(1)")).toBeNull();
    expect(safeMediaSrc("data:image/svg+xml;base64,PHN2Zy8+")).toBeNull();
    const tiny = "data:image/png;base64,iVBORw0KGgo=";
    expect(safeMediaSrc(tiny)).toBe(tiny);
    expect(safeMediaSrc(`data:image/png;base64,${"A".repeat(COMMENT_MAX)}`)).toBeNull();
  });

  it("reads YouTube ids and market slugs", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9wgGcQ")).toBe("dQw4w9wgGcQ");
    expect(youtubeId("https://youtu.be/dQw4w9wgGcQ")).toBe("dQw4w9wgGcQ");
    expect(youtubeId("https://example.com/watch?v=dQw4w9wgGcQ")).toBeNull();
    expect(marketSlugFromHref("/market/gta-vi-october-2027")).toBe("gta-vi-october-2027");
    expect(marketSlugFromHref("/m/gta-vi-october-2027")).toBe("gta-vi-october-2027");
    expect(marketSlugFromHref("/market/../etc")).toBeNull();
    expect(remainingCommentBudget("hi", 10)).toBe(COMMENT_MAX - 12);
  });
});
