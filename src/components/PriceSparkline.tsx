"use client";

import { useId } from "react";
import { formatUsd } from "@/lib/format";
import type { OhlcvCandle } from "@/lib/types";

interface PriceSparklineProps {
  candles: OhlcvCandle[];
}

export function PriceSparkline({ candles }: PriceSparklineProps) {
  const gradientId = useId();

  if (!candles || candles.length < 2) {
    return (
      <div className="h-36 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 flex items-center justify-center text-xs text-slate-500 px-4 text-center">
        Not enough 7-day price history available for this pool yet.
      </div>
    );
  }

  const closes = candles.map((c) => c.close);
  const first = closes[0];
  const last = closes[closes.length - 1];
  const minPrice = Math.min(...closes);
  const maxPrice = Math.max(...closes);
  const range = maxPrice - minPrice || maxPrice * 0.01 || 1;

  const pctChange = first > 0 ? ((last - first) / first) * 100 : 0;
  const isPositive = pctChange >= 0;
  const strokeColor = isPositive ? "#059669" : "#e11d48";

  const width = 360;
  const height = 112;
  const padX = 6;
  const padY = 10;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = closes.map((val, idx) => {
    const x = padX + (idx / (closes.length - 1)) * innerW;
    const y = padY + innerH - ((val - minPrice) / range) * innerH;
    return { x, y };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${(
    height - padY
  ).toFixed(1)} L${points[0].x.toFixed(1)},${(height - padY).toFixed(1)} Z`;

  const lastPoint = points[points.length - 1];

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-500">
          7-day range:{" "}
          <span className="font-medium text-slate-700">
            {formatUsd(minPrice)} – {formatUsd(maxPrice)}
          </span>
        </span>
        <span
          className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${
            isPositive
              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
              : "bg-rose-50 text-rose-700 border border-rose-200"
          }`}
        >
          {isPositive ? "+" : ""}
          {pctChange.toFixed(2)}% (7d)
        </span>
      </div>

      <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-28 overflow-visible"
          role="img"
          aria-label={`7-day price trend ${
            isPositive ? "up" : "down"
          } ${Math.abs(pctChange).toFixed(1)} percent`}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>
          <path d={areaPath} fill={`url(#${gradientId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx={lastPoint.x}
            cy={lastPoint.y}
            r="3.75"
            fill={strokeColor}
            stroke="#ffffff"
            strokeWidth="1.5"
          />
        </svg>
      </div>
    </div>
  );
}
