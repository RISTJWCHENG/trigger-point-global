import { describe, expect, it } from "vitest";
import { parseInlines, parseMarkdown, safeHref } from "./markdown";

describe("markdown", () => {
  it("keeps http links and drops javascript hrefs", () => {
    expect(safeHref("https://example.com")).toBe("https://example.com/");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(parseInlines("[x](javascript:alert(1))").some((item) => item.type === "link")).toBe(false);
  });

  it("parses image markdown without treating it as a link", () => {
    expect(parseInlines("see ![chart](https://example.com/a.png)")).toEqual([
      { type: "text", text: "see " },
      { type: "image", alt: "chart", href: "https://example.com/a.png" },
    ]);
    expect(parseMarkdown("![gif](https://example.com/a.gif)")[0]?.type).toBe("p");
  });

  it("parses strikethrough and numbered lists", () => {
    expect(parseInlines("keep ~~this~~ out")).toEqual([
      { type: "text", text: "keep " },
      { type: "strike", text: "this" },
      { type: "text", text: " out" },
    ]);
    expect(parseMarkdown("1. first\n2. second")[0]).toMatchObject({ type: "ol" });
  });
});
