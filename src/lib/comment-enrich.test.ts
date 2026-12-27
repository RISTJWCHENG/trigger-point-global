import { describe, expect, it } from "vitest";
import { avatarColorForKey, badgeFromShares, flattenCommentThreads, tradeNoteFromActivity } from "./comment-enrich";

describe("comment enrich", () => {
  it("gives the same principal a stable distinct avatar color", () => {
    expect(avatarColorForKey("aaaaa-aa")).toBe(avatarColorForKey("aaaaa-aa"));
    expect(avatarColorForKey("aaaaa-aa")).not.toBe(avatarColorForKey("bbbbb-bb"));
  });

  it("flattens nested replies under the root parent", () => {
    const roots = flattenCommentThreads<{ id: string; parent: string; replies: { id: string; parent: string; replies: unknown[] }[] }>([
      { id: "a", parent: "", replies: [] },
      { id: "b", parent: "a", replies: [] },
      { id: "c", parent: "b", replies: [] },
    ]);
    expect(roots).toHaveLength(1);
    expect(roots[0].replies.map((reply) => reply.id)).toEqual(["b", "c"]);
  });

  it("joins trades, orders, and share books", () => {
    expect(
      tradeNoteFromActivity(
        "p1",
        [{ user: "p1", side: "BUY", outcome: "YES", amount: 20, at: 2 }],
        [],
        "BINARY",
      ),
    ).toBe("bought 20 TP YES");
    expect(
      tradeNoteFromActivity("p1", [], [{ user: "p1", outcome: "NO", limitProb: 0.42, remaining: 180, status: "OPEN" }], "BINARY"),
    ).toBe("opened a 180 TP NO at 42% order");
    expect(badgeFromShares("SCALAR", 2, 0, [], [])).toBe("Higher");
    expect(badgeFromShares("BINARY", 0, 3, [], [])).toBe("NO");
  });
});
