"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "./lang";
import { cn, formatDateTime, formatPercent, formatTp } from "@/lib/format";
import { chartTimeTicks, type ChartFrame } from "@/lib/chart-axis";
import { formatScalarValue, scalarTicks } from "@/lib/scalar";
import type { AnswerView, PointView } from "@/lib/types";

const COLORS = ["var(--action)", "var(--yes)", "var(--no)", "#8C7355", "#5E7388", "#6E6A62", "#4F5E56", "#7A6A78"];
export const CHART_FRAMES = ["1H", "6H", "1D", "1W", "1M", "ALL"] as const;
export type { ChartFrame };
const WINDOWS: Record<ChartFrame, number> = {
  "1H": 3_600_000,
  "6H": 6 * 3_600_000,
  "1D": 86_400_000,
  "1W": 7 * 86_400_000,
  "1M": 30 * 86_400_000,
  ALL: 0,
};

export type ChartMarker = { t: number; p: number; side: string; outcome: string; amount: number };
export type ChartScale = { kind: "prob" } | { kind: "scalar"; low: number; high: number; unit: string };

export function filterChartPoints(points: PointView[], frame: ChartFrame): PointView[] {
  const now = points.length ? points[points.length - 1].t : Date.now();
  const windowMs = WINDOWS[frame];
  const filtered = windowMs ? points.filter((point) => point.t >= now - windowMs) : points;
  if (windowMs && filtered.length === 0 && points.length) {
    const last = points[points.length - 1];
    return [
      { ...last, t: now - windowMs },
      { ...last, t: now },
    ];
  }
  if (filtered.length === 1) {
    return [
      { ...filtered[0], t: windowMs ? now - windowMs : filtered[0].t },
      { ...filtered[0], t: filtered[0].t + 1 },
    ];
  }
  return filtered.length ? filtered : points;
}

export function ProbChart({
  points,
  answers,
  type,
  markers = [],
  showGraphToggle = true,
  heading,
  scale = { kind: "prob" },
  frame: frameProp,
  onFrameChange,
}: {
  points: PointView[];
  answers: AnswerView[];
  type: "BINARY" | "MULTIPLE";
  markers?: ChartMarker[];
  showGraphToggle?: boolean;
  heading?: string;
  scale?: ChartScale;
  frame?: ChartFrame;
  onFrameChange?: (frame: ChartFrame) => void;
}) {
  const { t } = useI18n();
  const frameLabel: Record<ChartFrame, string> = { "1H": t("hour1"), "6H": t("hour6"), "1D": t("day1"), "1W": t("week1"), "1M": t("month1"), ALL: t("chartAll") };
  const [innerFrame, setInnerFrame] = useState<ChartFrame>("ALL");
  const frame = frameProp ?? innerFrame;
  const [graph, setGraph] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [markerHover, setMarkerHover] = useState<number | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const height = 248;
  useLayoutEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    const sync = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const pad = { l: 0, r: 0, t: 14, b: 28 };
  const scalar = scale.kind === "scalar" ? scale : null;
  const yMin = scalar ? scalar.low : 0;
  const yMax = scalar ? scalar.high : 1;
  const ySpan = Math.max(1e-9, yMax - yMin);
  const showLive = type === "BINARY";

  function setFrame(next: ChartFrame) {
    if (!frameProp) setInnerFrame(next);
    onFrameChange?.(next);
  }

  const shown = useMemo(() => filterChartPoints(points, frame), [points, frame]);

  const series = useMemo(() => {
    if (type === "BINARY") {
      return [{ id: "YES", label: scalar ? scalar.unit || "Value" : t("yesSeries"), color: COLORS[0], values: shown.map((point) => point.snapshot.YES ?? point.p) }];
    }
    return answers.map((answer, index) => ({
      id: answer.id,
      label: answer.text,
      color: COLORS[index % COLORS.length],
      values: shown.map((point) => point.snapshot[answer.id] ?? answer.probability),
    }));
  }, [answers, scalar, shown, t, type]);

  const t0 = shown[0]?.t ?? 0;
  const t1 = shown[shown.length - 1]?.t ?? 1;
  const ticks = scalar ? scalarTicks(scalar.low, scalar.high) : [0, 0.25, 0.5, 0.75, 1];

  function formatTick(value: number) {
    if (!scalar) return String(Math.round(value * 100));
    return formatScalarValue(value);
  }

  const current = series[0]?.values[series[0].values.length - 1] ?? (scalar ? scalar.low : 0);
  const liveLabel = formatTick(current);
  const axisW = Math.max(36, Math.max(...ticks.map((tick) => formatTick(tick).length), liveLabel.length) * 7 + 10);
  const plotRight = Math.max(40, width - axisW - 10);
  const innerW = plotRight - pad.l;
  const innerH = height - pad.t - pad.b;
  const xAt = (time: number) => pad.l + ((t1 === t0 ? 0.5 : (time - t0) / (t1 - t0)) * innerW);
  const yAt = (value: number) => pad.t + (1 - Math.min(1, Math.max(0, (value - yMin) / ySpan))) * innerH;
  const currentY = yAt(current);
  const timeTicks = chartTimeTicks(t0, t1, frame);
  const pillW = Math.max(28, liveLabel.length * 7 + 10);
  const pillH = 16;
  const pillY = Math.min(height - pad.b - pillH, Math.max(pad.t, currentY - pillH / 2));

  const hoverPoint = hover === null ? null : shown[Math.max(0, Math.min(shown.length - 1, hover))];
  const hoverX = hoverPoint ? xAt(hoverPoint.t) : 0;

  function formatReadout(value: number) {
    if (!scalar) return formatPercent(value, 1);
    return `${formatScalarValue(value)}${scalar.unit ? ` ${scalar.unit}` : ""}`;
  }

  function move(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * width;
    const ratio = innerW <= 0 ? 0 : Math.min(1, Math.max(0, (svgX - pad.l) / innerW));
    const target = t0 + ratio * (t1 - t0);
    let best = 0;
    let bestDist = Infinity;
    shown.forEach((point, index) => {
      const dist = Math.abs(point.t - target);
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    });
    setHover(best);
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{heading || (scalar ? "Expected value" : t("probability"))}</h2>
          {showGraphToggle && (
            <label className="flex items-center gap-1.5 text-xs text-secondary">
              <input
                type="checkbox"
                checked={graph}
                onChange={(event) => setGraph(event.target.checked)}
                data-testid="graph-positions"
              />
              {t("graphPositions")}
            </label>
          )}
        </div>
        <div className="no-scrollbar flex max-w-full overflow-x-auto rounded-full bg-pill/80 p-0.5 text-[11px] font-medium tracking-wide">
          {CHART_FRAMES.map((item) => (
            <button
              key={item}
              type="button"
              data-testid={`chart-${item}`}
              onClick={() => setFrame(item)}
              className={cn("rounded-full px-2.5 py-1", frame === item ? "bg-card text-ink shadow-card" : "text-secondary hover:text-ink")}
            >
              {frameLabel[item]}
            </button>
          ))}
        </div>
      </div>
      <div className="relative" ref={hostRef}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          preserveAspectRatio="none"
          className="h-[248px] w-full touch-none"
          role="img"
          aria-label={heading || scalar ? `${heading || "Expected value"} history` : "Probability history"}
          data-testid="price-chart"
          onPointerMove={move}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((tick) => {
            const y = yAt(tick);
            const covered = showLive && Math.abs(y - currentY) < 10;
            return (
              <g key={tick}>
                <line x1={pad.l} x2={plotRight} y1={y} y2={y} stroke="var(--line)" strokeWidth="1" />
                {!covered && (
                  <text
                    x={width}
                    y={y + 3}
                    textAnchor="end"
                    fill="var(--muted)"
                    fontSize="11"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {formatTick(tick)}
                  </text>
                )}
              </g>
            );
          })}
          {type === "BINARY" && series[0] && (
            <path
              d={`${series[0].values
                .map((value, index) => `${index === 0 ? "M" : "L"}${xAt(shown[index].t).toFixed(1)},${yAt(value).toFixed(1)}`)
                .join(" ")} L${xAt(t1).toFixed(1)},${yAt(yMin).toFixed(1)} L${xAt(t0).toFixed(1)},${yAt(yMin).toFixed(1)} Z`}
              fill="var(--action)"
              opacity="0.08"
            />
          )}
          {series.map((item) => (
            <path
              key={item.id}
              d={item.values
                .map((value, index) => `${index === 0 ? "M" : "L"}${xAt(shown[index].t).toFixed(1)},${yAt(value).toFixed(1)}`)
                .join(" ")}
              fill="none"
              stroke={item.color}
              strokeWidth="1.8"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {showLive && series[0] && (
            <>
              <line
                x1={pad.l}
                x2={plotRight}
                y1={currentY}
                y2={currentY}
                stroke="var(--figure)"
                strokeWidth="1"
                strokeDasharray="3 4"
                opacity="0.7"
              />
              <circle
                cx={xAt(t1)}
                cy={currentY}
                r="3.2"
                fill="var(--figure)"
                stroke="var(--card)"
                strokeWidth="1.4"
                data-testid="chart-live-dot"
              />
              <g data-testid="chart-live-pill">
                <rect x={width - pillW} y={pillY} width={pillW} height={pillH} rx="4" fill="var(--figure)" />
                <text
                  x={width - pillW / 2}
                  y={pillY + 11.5}
                  textAnchor="middle"
                  fill="var(--card)"
                  fontSize="10"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {liveLabel}
                </text>
              </g>
            </>
          )}
          {timeTicks.map((tick) => (
            <text
              key={`${tick.t}-${tick.label}`}
              x={xAt(tick.t)}
              y={height - 8}
              textAnchor={tick.anchor}
              fill="var(--muted)"
              fontSize="10"
              opacity="0.85"
              data-testid="chart-time-tick"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {tick.label}
            </text>
          ))}
          {graph &&
            markers
              .filter((marker) => marker.t >= t0 && marker.t <= t1)
              .map((marker, index) => (
                <circle
                  key={`${marker.t}-${index}`}
                  cx={xAt(marker.t)}
                  cy={yAt(marker.p)}
                  r="4.5"
                  data-testid="position-marker"
                  fill={marker.side === "SELL" ? "var(--card)" : marker.outcome === "NO" || marker.outcome === "Lower" ? "var(--no)" : "var(--yes)"}
                  stroke={marker.outcome === "NO" || marker.outcome === "Lower" ? "var(--no)" : "var(--yes)"}
                  strokeWidth="1.6"
                  onPointerEnter={() => setMarkerHover(index)}
                  onPointerLeave={() => setMarkerHover(null)}
                />
              ))}
          {hoverPoint && (
            <line x1={hoverX} x2={hoverX} y1={pad.t} y2={height - pad.b} stroke="var(--ink)" strokeWidth="1" opacity="0.35" />
          )}
          {hoverPoint &&
            series.map((item) => (
              <circle
                key={item.id}
                cx={hoverX}
                cy={yAt(item.values[hover ?? 0] ?? yMin)}
                r="3.5"
                fill="var(--card)"
                stroke={item.color}
                strokeWidth="1.6"
              />
            ))}
        </svg>
        {graph && markerHover !== null && markers.filter((marker) => marker.t >= t0 && marker.t <= t1)[markerHover] && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border border-line bg-card px-2.5 py-2 text-xs shadow-card" data-testid="marker-tip">
            {(() => {
              const marker = markers.filter((item) => item.t >= t0 && item.t <= t1)[markerHover];
              return (
                <>
                  <div className="text-ink">
                    {marker.side === "SELL" ? t("sold") : t("bought")} {formatTp(marker.amount)} TP {marker.outcome}
                  </div>
                  <div className="text-secondary">
                    {formatReadout(marker.p)} · {formatDateTime(marker.t)}
                  </div>
                </>
              );
            })()}
          </div>
        )}
        {hoverPoint && (
          <div
            className="pointer-events-none absolute top-3 z-10 w-max max-w-[240px] rounded-lg border border-line bg-card px-2.5 py-2 text-xs shadow-card"
            data-testid="chart-tooltip"
            style={{ left: `clamp(8px, ${(hoverX / width) * 100}%, calc(100% - 200px))` }}
          >
            <div className="text-muted">{formatDateTime(hoverPoint.t)}</div>
            <div className="mt-1 space-y-0.5">
              {series.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-secondary">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
                    {item.label}
                  </span>
                  <span className="num font-medium text-ink">{formatReadout(item.values[hover ?? 0] ?? yMin)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {type === "MULTIPLE" && (
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-secondary">
          {series.map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export { ProbChart as PriceChart };
