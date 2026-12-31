import { describe, expect, it } from "vitest";
import { aggregateAnswerBooks, aggregateOrderBook } from "./order-book";

describe("order book aggregation", () => {
  it("sums resting size at each limit and sorts the best price first", () => {
    const book = aggregateOrderBook([
      { outcome: "YES", limitProb: 0.42, remaining: 10 },
      { outcome: "YES", limitProb: 0.42, remaining: 15 },
      { outcome: "YES", limitProb: 0.37, remaining: 8 },
      { outcome: "NO", limitProb: 0.33, remaining: 20 },
      { outcome: "NO", limitProb: 0.4, remaining: 5 },
      { outcome: "YES", limitProb: 0.5, remaining: 0 },
    ]);
    expect(book.yes).toEqual([
      { limitProb: 0.42, amount: 25 },
      { limitProb: 0.37, amount: 8 },
    ]);
    expect(book.no).toEqual([
      { limitProb: 0.4, amount: 5 },
      { limitProb: 0.33, amount: 20 },
    ]);
  });

  it("keeps independent answers on separate books", () => {
    const orders = [
      { outcome: "a0:YES", limitProb: 0.4, remaining: 10 },
      { outcome: "a1:YES", limitProb: 0.4, remaining: 7 },
      { outcome: "a0:NO", limitProb: 0.55, remaining: 3 },
    ];
    const books = aggregateAnswerBooks(orders, ["a0", "a1"]);
    expect(books[0].yes).toEqual([{ limitProb: 0.4, amount: 10 }]);
    expect(books[0].no).toEqual([{ limitProb: 0.55, amount: 3 }]);
    expect(books[1].yes).toEqual([{ limitProb: 0.4, amount: 7 }]);
    expect(books[1].no).toEqual([]);
  });
});