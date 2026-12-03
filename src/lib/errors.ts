export class TradeError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "TradeError";
    this.status = status;
    this.code = code ?? codeForStatus(status);
  }
}

export function codeForStatus(status: number) {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  return "bad_request";
}

export function errorPayload(error: unknown): { status: number; body: { error: string; code: string } } {
  if (error instanceof TradeError) {
    return { status: error.status, body: { error: error.message, code: error.code } };
  }
  return { status: 500, body: { error: "Something went wrong. Please try again.", code: "internal" } };
}

export function wantsNotification(
  prefs: { notifyTrades: boolean; notifyMoves: boolean; notifyResolutions: boolean; notifySocial: boolean },
  type: string,
) {
  if (type === "TRADE") return prefs.notifyTrades;
  if (type === "MOVE" || type === "ALERT") return prefs.notifyMoves;
  if (type === "RESOLUTION" || type === "DISPUTE") return prefs.notifyResolutions;
  return prefs.notifySocial;
}
