"use client";

import { useId, useState, type MouseEvent } from "react";
import { formatUsd } from "@/lib/format";
import type { OhlcvCandle } from "@/lib/types";

interface PriceSparklineProps {
  candles: OhlcvCandle[];
}

function formatCandleTimestamp(unixSec: number): string {
  const date = new Date(unixSec * 1000);
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function PriceSparkline({ candles }: PriceSparklineProps) {
  const gradientId = useId();
  const glowId = useId();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!candles || candles.length < 2) {
    return (
      <div className="h-60 rounded-xl border border-dashed border-white/10 bg-[#0d0d10] flex items-center justify-center text-xs text-zinc-500 px-4 text-center">
        Not enough 7-day price history available for this pool yet.
      </div>
    );
  }

  const closes = candles.map((c) => c.close);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const minPrice = Math.min(...closes);
  const maxPrice = Math.max(...closes);
  const midPrice = (minPrice + maxPrice) / 2;
  const range = maxPrice - minPrice || maxPrice * 0.01 || 1;

  const minIdx = closes.indexOf(minPrice);
  const maxIdx = closes.indexOf(maxPrice);

  const pctChange = first > 0 ? ((last - first) / first) * 100 : 0;
  const isPositive = pctChange >= 0;
  const strokeColor = isPositive ? "#22c55e" : "#f43f5e";

  const width = 680;
  const height = 220;
  const padLeft = 12;
  const padRight = 12;
  const padTop = 22;
  const padBottom = 20;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const points = candles.map((candle, idx) => {
    const x = padLeft + (idx / (candles.length - 1)) * innerW;
    const y = padTop + innerH - ((candle.close - minPrice) / range) * innerH;
    return { x, y, candle };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${(
    height - padBottom
  ).toFixed(1)} L${points[0].x.toFixed(1)},${(height - padBottom).toFixed(1)} Z`;

  const activePoint =
    hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const highPoint = points[maxIdx];
  const lowPoint = points[minIdx];

  function handleMouseMove(e: MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(padLeft, Math.min(width - padRight, relX));
    const ratio = (clampedX - padLeft) / innerW;
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <span className="text-zinc-400">
            7d Low:{" "}
            <strong className="text-zinc-200 font-semibold">
              {formatUsd(minPrice)}
            </strong>
          </span>
          <span className="text-zinc-700">·</span>
          <span className="text-zinc-400">
            7d High:{" "}
            <strong className="text-zinc-200 font-semibold">
              {formatUsd(maxPrice)}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {activePoint ? (
            <span className="rounded-lg border border-white/10 bg-zinc-900/90 px-2.5 py-1 text-[11px] text-zinc-200 tabular-nums">
              {formatCandleTimestamp(activePoint.candle.timestamp)} ·{" "}
              <strong className="text-white">
                {formatUsd(activePoint.candle.close)}
              </strong>
            </span>
          ) : (
            <span className="text-[11px] text-zinc-500">
              Hover chart to inspect price
            </span>
          )}
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
              isPositive
                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/25"
                : "bg-rose-500/15 text-rose-400 border-rose-500/25"
            }`}
          >
            {isPositive ? "+" : ""}
            {pctChange.toFixed(2)}% (7d)
          </span>
        </div>
      </div>

      <div className="relative rounded-xl border border-white/[0.06] bg-[#0b0b0e] p-3">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-56 overflow-visible cursor-crosshair select-none"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={`Interactive 7-day price chart ${
            isPositive ? "up" : "down"
          } ${Math.abs(pctChange).toFixed(1)} percent`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
            </linearGradient>
            <filter id={glowId} x="-10%" y="-20%" width="120%" height="140%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="3"
                floodColor={strokeColor}
                floodOpacity="0.45"
              />
            </filter>
          </defs>

          {/* Subtle dotted horizontal gridlines */}
          {[
            { y: padTop, label: formatUsd(maxPrice) },
            { y: padTop + innerH / 2, label: formatUsd(midPrice) },
            { y: height - padBottom, label: formatUsd(minPrice) },
          ].map((grid, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={grid.y}
                x2={width - padRight}
                y2={grid.y}
                stroke="rgba(255,255,255,0.07)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <text
                x={width - padRight}
                y={grid.y - 4}
                textAnchor="end"
                className="fill-zinc-500 text-[10px] tabular-nums"
              >
                {grid.label}
              </text>
            </g>
          ))}

          {/* Area fill & glowing line */}
          <path d={areaPath} fill={`url(#${gradientId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter={`url(#${glowId})`}
          />

          {/* High & Low markers */}
          {highPoint && (
            <g>
              <circle
                cx={highPoint.x}
                cy={highPoint.y}
                r="3.5"
                fill="#10b981"
                stroke="#09090b"
                strokeWidth="1.5"
              />
              <text
                x={Math.min(width - 42, Math.max(26, highPoint.x))}
                y={Math.max(12, highPoint.y - 8)}
                textAnchor="middle"
                className="fill-emerald-400 text-[10px] font-semibold tabular-nums"
              >
                H {formatUsd(highPoint.candle.close)}
              </text>
            </g>
          )}

          {lowPoint && minIdx !== maxIdx && (
            <g>
              <circle
                cx={lowPoint.x}
                cy={lowPoint.y}
                r="3.5"
                fill="#f43f5e"
                stroke="#09090b"
                strokeWidth="1.5"
              />
              <text
                x={Math.min(width - 42, Math.max(26, lowPoint.x))}
                y={Math.min(height - 3, lowPoint.y + 13)}
                textAnchor="middle"
                className="fill-rose-400 text-[10px] font-semibold tabular-nums"
              >
                L {formatUsd(lowPoint.candle.close)}
              </text>
            </g>
          )}

          {/* Hover crosshair & active dot */}
          {activePoint && (
            <g>
              <line
                x1={activePoint.x}
                y1={padTop - 6}
                x2={activePoint.x}
                y2={height - padBottom}
                stroke="rgba(255,255,255,0.22)"
                strokeDasharray="2 3"
                strokeWidth="1"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="7"
                fill={strokeColor}
                fillOpacity="0.22"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4"
                fill="#fafafa"
                stroke={strokeColor}
                strokeWidth="2"
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
