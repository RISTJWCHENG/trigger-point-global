import { describe, expect, it } from "vitest";
import { holdingNote, splitTradeNote } from "./comment-note";
import { formatCommentTime } from "./format";

describe("comment notes", () => {
  it("marks amounts and YES/NO sides in a trade phrase", () => {
    expect(splitTradeNote("bought 20 TP YES")).toEqual([
      { kind: "text", text: "bought " },
      { kind: "amount", text: "20" },
      { kind: "text", text: " TP " },
      { kind: "yes", text: "YES" },
    ]);
    expect(splitTradeNote("opened a 180 TP NO at 42% order").some((part) => part.kind === "no" && part.text === "NO")).toBe(true);
    expect(splitTradeNote("holding Higher").at(-1)).toEqual({ kind: "yes", text: "Higher" });
    expect(holdingNote("Lower")).toBe("holding Lower");
  });

  it("formats compact comment ages", () => {
    const now = Date.parse("2026-12-27T12:00:00.000Z");
    expect(formatCommentTime(now - 10_000, now)).toBe("just now");
    expect(formatCommentTime(now - 5 * 60_000, now)).toBe("5m");
    expect(formatCommentTime(now - 27 * 60_000, now)).toBe("27m");
    expect(formatCommentTime(now - 7 * 3_600_000, now)).toBe("7h");
    expect(formatCommentTime(now - 3 * 86_400_000, now)).toBe("3d");
    expect(formatCommentTime(now - 40 * 86_400_000, now)).toBe("1mo");
    expect(formatCommentTime(now - 400 * 86_400_000, now)).toBe("1y");
  });
});
