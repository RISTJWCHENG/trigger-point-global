export type ChartFrame = "1H" | "6H" | "1D" | "1W" | "1M" | "ALL";

export type ChartTimeTick = {
  t: number;
  label: string;
  anchor: "start" | "middle" | "end";
};

const HOUR = 3_600_000;
const DAY = 86_400_000;

export function formatChartTick(t: number, frame: ChartFrame, spanMs: number): string {
  const date = new Date(t);
  const useTime = frame === "1H" || frame === "6H" || frame === "1D" || spanMs <= 36 * HOUR;
  if (useTime) {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(date);
  }
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

/** Three to five UTC labels along the chart baseline. The last tick reads Now when the series ends near the present. */
export function chartTimeTicks(t0: number, t1: number, frame: ChartFrame, now = Date.now()): ChartTimeTick[] {
  if (!(t1 > t0)) {
    return [{ t: t0, label: Math.abs(now - t0) < 10 * 60_000 ? "Now" : formatChartTick(t0, frame, 0), anchor: "start" }];
  }
  const span = t1 - t0;
  const count = span < HOUR ? 3 : span < 7 * DAY ? 4 : 5;
  const raw = Array.from({ length: count }, (_, index) => {
    const t = t0 + (span * index) / (count - 1);
    const last = index === count - 1;
    const live = last && Math.abs(now - t1) < 10 * 60_000;
    return { t, label: live ? "Now" : formatChartTick(t, frame, span) };
  });
  const unique: { t: number; label: string }[] = [];
  for (const tick of raw) {
    const prev = unique[unique.length - 1];
    if (prev && prev.label === tick.label) {
      unique[unique.length - 1] = tick;
      continue;
    }
    unique.push(tick);
  }
  return unique.map((tick, index) => ({
    ...tick,
    anchor: index === 0 ? "start" : index === unique.length - 1 ? "end" : "middle",
  }));
}
