import { describe, expect, it } from "vitest";
import { TradeError, errorPayload, wantsNotification } from "./errors";

describe("api errors", () => {
  it("returns a stable error and code", () => {
    const payload = errorPayload(new TradeError("Sign in required", 401));
    expect(payload.status).toBe(401);
    expect(payload.body).toEqual({ error: "Sign in required", code: "unauthorized" });
    expect(errorPayload(new Error("boom")).body.code).toBe("internal");
  });
});

describe("notification preferences", () => {
  const prefs = { notifyTrades: true, notifyMoves: false, notifyResolutions: true, notifySocial: false };
  it("follows the type", () => {
    expect(wantsNotification(prefs, "TRADE")).toBe(true);
    expect(wantsNotification(prefs, "ALERT")).toBe(false);
    expect(wantsNotification(prefs, "TIP")).toBe(false);
    expect(wantsNotification(prefs, "RESOLUTION")).toBe(true);
  });
});
