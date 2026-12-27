import { describe, expect, it } from "vitest";
import { chartTimeTicks, formatChartTick } from "./chart-axis";

describe("chart time ticks", () => {
  const now = Date.parse("2026-12-27T15:00:00.000Z");

  it("uses clock times on a short window and dates on ALL", () => {
    expect(formatChartTick(Date.parse("2026-12-26T12:00:00.000Z"), "1H", HOUR)).toBe("12:00");
    expect(formatChartTick(Date.parse("2026-12-26T12:00:00.000Z"), "ALL", 10 * DAY)).toBe("Dec 26");
  });

  it("places three to five ticks with Now on a live series", () => {
    const hour = chartTimeTicks(now - HOUR, now, "1H", now);
    expect(hour).toHaveLength(4);
    expect(hour[0]?.anchor).toBe("start");
    expect(hour[hour.length - 1]).toMatchObject({ label: "Now", anchor: "end" });

    const all = chartTimeTicks(now - 20 * DAY, now, "ALL", now);
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all.length).toBeLessThanOrEqual(5);
    expect(all[0]?.label).toMatch(/Dec/);
    expect(all[all.length - 1]?.label).toBe("Now");
  });

  it("drops a repeated clock label on a short series", () => {
    const ticks = chartTimeTicks(now - 20_000, now, "ALL", now);
    const labels = ticks.map((tick) => tick.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels[labels.length - 1]).toBe("Now");
  });
});

const HOUR = 3_600_000;
const DAY = 86_400_000;
