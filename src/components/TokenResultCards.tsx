"use client";

import { useState } from "react";
import {
  formatTokenAmount,
  formatUsd,
  formatUsdCompact,
  shortenAddress,
} from "@/lib/format";
import { WRAPPED_SOL_MINT_CLIENT } from "@/lib/constants";
import type { TokenCheckResponse, Verdict } from "@/lib/types";
import { PriceSparkline } from "./PriceSparkline";
import { TokenAvatar } from "./TokenAvatar";

interface TokenResultCardsProps {
  result: TokenCheckResponse;
}

const VERDICT_STYLES: Record<
  Verdict,
  {
    label: string;
    subtitle: string;
    badgeClass: string;
    ringStroke: string;
    dotClass: string;
    glowRgba: string;
  }
> = {
  SAFE: {
    label: "SAFE",
    subtitle: "Passed core liquidity & authority checks",
    badgeClass:
      "bg-emerald-500/15 text-emerald-400 border-emerald-500/25 shadow-[0_0_16px_rgba(16,185,129,0.14)]",
    ringStroke: "#10b981",
    dotClass: "bg-emerald-400",
    glowRgba: "rgba(16,185,129,0.35)",
  },
  CAUTION: {
    label: "CAUTION",
    subtitle: "Review trade-offs before sizing in",
    badgeClass:
      "bg-amber-500/15 text-amber-400 border-amber-500/25 shadow-[0_0_16px_rgba(245,158,11,0.14)]",
    ringStroke: "#f59e0b",
    dotClass: "bg-amber-400",
    glowRgba: "rgba(245,158,11,0.35)",
  },
  HIGH_RISK: {
    label: "HIGH RISK",
    subtitle: "Major liquidity or control red flags",
    badgeClass:
      "bg-rose-500/15 text-rose-400 border-rose-500/25 shadow-[0_0_16px_rgba(244,63,94,0.14)]",
    ringStroke: "#f43f5e",
    dotClass: "bg-rose-400",
    glowRgba: "rgba(244,63,94,0.35)",
  },
};

function formatPoolAge(ageDays: number | null | undefined): string {
  if (ageDays === null || ageDays === undefined) return "Age unknown";
  if (ageDays < 1) {
    const hours = Math.max(1, Math.round(ageDays * 24));
    return `${hours}h old`;
  }
  const days = Math.floor(ageDays);
  return `${days.toLocaleString()}d old`;
}

function computeSafetyScore(
  result: TokenCheckResponse,
  hasMintAuthority: boolean,
  hasFreezeAuthority: boolean,
  isWrappedSol: boolean
): number {
  const { derivedAnalysis, topPool, onChain, metadata } = result;
  let score = 100;

  const reserve = derivedAnalysis.topPoolReserveUsd;
  if (reserve === null || reserve <= 0) {
    score -= 48;
  } else if (reserve < 10_000) {
    score -= 32;
  } else if (reserve < 100_000) {
    score -= 14;
  } else if (reserve < 500_000) {
    score -= 5;
  }

  const slip = derivedAnalysis.estimatedSlippagePct;
  if (slip !== null) {
    if (slip >= 15) score -= 28;
    else if (slip >= 3) score -= 12;
    else if (slip >= 1) score -= 4;
  } else if (derivedAnalysis.spotPriceUsd === null) {
    score -= 25;
  }

  const establishedVerified =
    metadata.gtVerified && reserve !== null && reserve >= 5_000_000;
  if (hasFreezeAuthority && !isWrappedSol) {
    score -= establishedVerified ? 10 : 24;
  }
  if (hasMintAuthority && !isWrappedSol) {
    score -= establishedVerified ? 8 : 22;
  }

  if (onChain?.extensions) {
    if (onChain.extensions.hasPermanentDelegate) score -= 30;
    if (onChain.extensions.hasTransferFee && (onChain.extensions.transferFeeBps ?? 0) > 0) {
      score -= 10;
    }
    if (onChain.extensions.hasTransferHook) score -= 8;
    if (onChain.extensions.hasMintCloseAuthority) score -= 8;
    if (onChain.extensions.hasPausable) score -= 8;
  }

  if (!isWrappedSol) {
    const top10Pct =
      onChain?.top10ConcentrationPct ?? metadata.coingeckoTop10Pct;
    const isBlueChipRenounced =
      metadata.gtVerified &&
      (metadata.holdersCount ?? 0) >= 50_000 &&
      reserve !== null &&
      reserve >= 500_000 &&
      !hasMintAuthority &&
      !hasFreezeAuthority;
    if (top10Pct !== null && !isBlueChipRenounced) {
      if (top10Pct >= 80) score -= 20;
      else if (top10Pct >= 50) score -= 10;
    }
  }

  if (topPool?.ageDays !== null && topPool?.ageDays !== undefined) {
    if (topPool.ageDays < 1) score -= 20;
    else if (topPool.ageDays < 7) score -= 8;
  }

  if (metadata.isHoneypot === "yes" || metadata.isHoneypot === true) {
    score -= 50;
  }

  const clamped = Math.max(4, Math.min(99, Math.round(score)));
  if (derivedAnalysis.verdict === "SAFE") return Math.max(76, clamped);
  if (derivedAnalysis.verdict === "CAUTION") {
    return Math.min(74, Math.max(46, clamped));
  }
  return Math.min(44, clamped);
}

export function TokenResultCards({ result }: TokenResultCardsProps) {
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedMint, setCopiedMint] = useState(false);

  const { metadata, onChain, topPool, ohlcv, recentTrades, derivedAnalysis } =
    result;
  const verdictMeta = VERDICT_STYLES[derivedAnalysis.verdict];
  const symbol = metadata.symbol || "TOKEN";
  const name = metadata.name || "Unknown Solana Token";
  const isWrappedSol = result.address === WRAPPED_SOL_MINT_CLIENT;

  const hasMintAuthority = onChain
    ? onChain.mintAuthority !== null
    : metadata.coingeckoMintAuthority === "yes";
  const hasFreezeAuthority = onChain
    ? onChain.freezeAuthority !== null
    : metadata.coingeckoFreezeAuthority === "yes";

  const top10Pct =
    onChain?.top10ConcentrationPct ?? metadata.coingeckoTop10Pct;

  const safetyScore = computeSafetyScore(
    result,
    hasMintAuthority,
    hasFreezeAuthority,
    isWrappedSol
  );

  // SVG circular gauge geometry
  const ringRadius = 36;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    ringCircumference - (safetyScore / 100) * ringCircumference;

  const buys = topPool?.buys24h ?? 0;
  const sells = topPool?.sells24h ?? 0;
  const totalTx = buys + sells;
  const buyPct = totalTx > 0 ? Math.round((buys / totalTx) * 100) : 50;

  const keepPct =
    derivedAnalysis.estimatedSlippagePct !== null
      ? Math.max(0, 100 - derivedAnalysis.estimatedSlippagePct)
      : null;

  const slippageTone =
    derivedAnalysis.estimatedSlippagePct === null
      ? "bg-zinc-800 text-zinc-400 border-white/10"
      : derivedAnalysis.estimatedSlippagePct >= 15
      ? "bg-rose-500/15 text-rose-400 border-rose-500/25"
      : derivedAnalysis.estimatedSlippagePct >= 3
      ? "bg-amber-500/15 text-amber-400 border-amber-500/25"
      : "bg-emerald-500/15 text-emerald-400 border-emerald-500/25";

  async function handleCopyMint() {
    try {
      await navigator.clipboard.writeText(result.address);
      setCopiedMint(true);
      setTimeout(() => setCopiedMint(false), 1800);
    } catch {
      // clipboard blocked
    }
  }

  async function handleCopySummary() {
    const slippageStr =
      derivedAnalysis.estimatedSlippagePct !== null
        ? `${derivedAnalysis.estimatedSlippagePct.toFixed(2)}%`
        : "N/A";
    const lines = [
      `TrueWorth Token Check — ${name} (${symbol})`,
      `Verdict: ${verdictMeta.label} (${safetyScore}/100 TrueWorth Score)`,
      `Mint: ${result.address}`,
      `Spot Price: ${formatUsd(derivedAnalysis.spotPriceUsd)}`,
      `Paper Value (${formatTokenAmount(
        derivedAnalysis.simulatedTokenAmount
      )} ${symbol}): ${formatUsd(derivedAnalysis.paperValueUsd)}`,
      `Est. Real Cash-Out: ${formatUsd(
        derivedAnalysis.estimatedRealizableUsd
      )} (${slippageStr} est. slippage)`,
      `Top Pool Liquidity: ${formatUsdCompact(derivedAnalysis.topPoolReserveUsd)} (${
        topPool?.dexName || "DEX"
      })`,
      `Can creators print more?: ${hasMintAuthority ? "Yes (Active)" : "No (Disabled)"}`,
      `Can tokens be frozen?: ${hasFreezeAuthority ? "Yes (Active)" : "No (Disabled)"}`,
      "",
      "Key Checks:",
      ...derivedAnalysis.reasons.slice(0, 4).map((r) => `• ${r}`),
      "",
      "Note: Cash-out estimates & verdicts are TrueWorth calculations (not financial advice). Market data via CoinGecko API & GeckoTerminal.",
    ];

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2200);
    } catch {
      // clipboard blocked
    }
  }

  return (
    <div className="space-y-4">
      {/* Token Identity & Attribution Strip */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <TokenAvatar
            imageUrl={metadata.imageUrl}
            symbol={symbol}
            name={name}
            size="lg"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-zinc-50">
                {name}
              </h2>
              <span className="rounded-lg border border-white/10 bg-zinc-900 px-2 py-0.5 text-xs font-semibold text-zinc-300">
                {symbol}
              </span>
              {metadata.gtVerified && (
                <span className="rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                  Verified
                </span>
              )}
              {onChain?.tokenProgram === "token-2022" && (
                <span className="rounded-full bg-zinc-800 border border-white/10 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
                  Token-2022
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-zinc-400 mt-1">
              <button
                type="button"
                onClick={handleCopyMint}
                className="font-mono hover:text-zinc-200 transition cursor-pointer"
                title="Copy full mint address"
              >
                {shortenAddress(result.address, 6, 6)}{" "}
                <span className="text-emerald-400 font-sans font-medium ml-1">
                  {copiedMint ? "Copied!" : "Copy"}
                </span>
              </button>
              <span className="text-zinc-700">·</span>
              <span className="tabular-nums">
                Spot:{" "}
                <strong className="text-zinc-200">
                  {formatUsd(derivedAnalysis.spotPriceUsd)}
                </strong>
              </span>
              {metadata.holdersCount !== null && (
                <>
                  <span className="text-zinc-700">·</span>
                  <span className="tabular-nums">
                    {metadata.holdersCount.toLocaleString()} holders
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:items-end gap-1 text-[11px] text-zinc-500">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="https://www.coingecko.com/en/api/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-zinc-200 underline decoration-zinc-700 underline-offset-2 transition"
            >
              Powered by CoinGecko API
            </a>
            <span className="text-zinc-700">·</span>
            <a
              href="https://www.geckoterminal.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-zinc-200 underline decoration-zinc-700 underline-offset-2 transition"
            >
              On-chain data provided by GeckoTerminal
            </a>
          </div>
          <span className="text-zinc-500 tabular-nums">
            Simulating {formatTokenAmount(derivedAnalysis.simulatedTokenAmount)}{" "}
            {symbol}
            {derivedAnalysis.isDefaultReferenceAmount
              ? " (~$100 sample)"
              : " (your holding)"}
          </span>
        </div>
      </div>

      {/* Top KPI Bento Row: 4 Compact KPI Tiles + 1 Metallic Hero Highlight Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Tile 1: Paper Value */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-400">
                Paper Value
              </span>
              <span className="text-[11px] text-zinc-500">Wallet view</span>
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {formatUsd(derivedAnalysis.paperValueUsd)}
              </div>
              <p className="text-xs text-zinc-500 mt-1 tabular-nums truncate">
                @ {formatUsd(derivedAnalysis.spotPriceUsd)} / {symbol}
              </p>
            </div>
          </div>

          {/* Tile 2: Real Cash-Out */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-400">
                Real Cash-Out
              </span>
              {keepPct !== null && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${slippageTone}`}
                >
                  Keep {keepPct.toFixed(1)}%
                </span>
              )}
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-emerald-400 tabular-nums">
                {formatUsd(derivedAnalysis.estimatedRealizableUsd)}
              </div>
              <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                {derivedAnalysis.cashOutGapUsd !== null
                  ? `-${formatUsd(derivedAnalysis.cashOutGapUsd)} pool gap`
                  : "No active exit pool"}
              </p>
            </div>
          </div>

          {/* Tile 3: Est. Slippage */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-400">
                Est. Slippage
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${slippageTone}`}
              >
                {derivedAnalysis.estimatedSlippagePct === null
                  ? "N/A"
                  : derivedAnalysis.estimatedSlippagePct >= 15
                  ? "Severe"
                  : derivedAnalysis.estimatedSlippagePct >= 3
                  ? "Noticeable"
                  : "Minimal"}
              </span>
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {derivedAnalysis.estimatedSlippagePct !== null
                  ? `${derivedAnalysis.estimatedSlippagePct.toFixed(2)}%`
                  : "—"}
              </div>
              <p className="text-xs text-zinc-500 mt-1">
                AMM price impact est.
              </p>
            </div>
          </div>

          {/* Tile 4: Pool Depth */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-400">
                Pool Depth
              </span>
              <span className="text-[11px] text-zinc-500 tabular-nums">
                {formatPoolAge(topPool?.ageDays)}
              </span>
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {formatUsdCompact(derivedAnalysis.topPoolReserveUsd)}
              </div>
              <p className="text-xs text-zinc-500 mt-1 truncate">
                {topPool?.dexName || "No DEX pool"}
              </p>
            </div>
          </div>
        </div>

        {/* Hero Highlight Card (Metallic Obsidian/Silver-Slate Sheen) */}
        <div className="lg:col-span-4 rounded-2xl border border-white/[0.13] bg-gradient-to-br from-[#1d1e26] via-[#13141a] to-[#0d0e12] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_20px_40px_rgba(0,0,0,0.4)] p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                TrueWorth Score
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide ${verdictMeta.badgeClass}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${verdictMeta.dotClass}`}
                  />
                  {verdictMeta.label}
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-snug pt-0.5">
                {verdictMeta.subtitle}
              </p>
            </div>

            {/* Animated SVG Circular Progress Ring Gauge */}
            <div className="relative h-24 w-24 shrink-0 flex items-center justify-center">
              <svg
                viewBox="0 0 88 88"
                className="h-24 w-24 -rotate-90"
                role="img"
                aria-label={`TrueWorth safety and liquidity score ${safetyScore} out of 100`}
              >
                <circle
                  cx="44"
                  cy="44"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="7"
                />
                <circle
                  cx="44"
                  cy="44"
                  r={ringRadius}
                  fill="none"
                  stroke={verdictMeta.ringStroke}
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  style={{
                    transition: "stroke-dashoffset 600ms cubic-bezier(0.22, 1, 0.36, 1)",
                    filter: `drop-shadow(0 0 8px ${verdictMeta.glowRgba})`,
                  }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-bold tracking-tight text-white tabular-nums">
                  {safetyScore}
                </span>
                <span className="text-[10px] text-zinc-400">/ 100</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-zinc-100 text-xs font-semibold px-3.5 py-2 transition cursor-pointer"
          >
            <svg
              className="h-3.5 w-3.5 text-zinc-300"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
            {copiedSummary
              ? "Copied Shareable Summary!"
              : "Copy Shareable Summary"}
          </button>
        </div>
      </div>

      {/* Main Asymmetric Bento Row: 8 Cols Chart / 4 Cols Safety & Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left (8 cols): Interactive 7-Day Price & Liquidity Chart Card */}
        <section className="lg:col-span-8 rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                7-Day Price &amp; Liquidity Trend
              </span>
              <h3 className="text-lg font-bold tracking-tight text-zinc-50 mt-0.5">
                {topPool ? topPool.name : `${symbol} Market Trend`}
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                4-hour intervals from the deepest DEX pool
                {topPool?.dexName ? ` on ${topPool.dexName}` : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <div className="rounded-xl border border-white/[0.07] bg-[#141418] px-3 py-1.5">
                <span className="text-zinc-500">24h Vol: </span>
                <strong className="text-zinc-200">
                  {formatUsdCompact(topPool?.volume24hUsd)}
                </strong>
              </div>
              {topPool?.marketCapUsd !== null &&
                topPool?.marketCapUsd !== undefined && (
                  <div className="rounded-xl border border-white/[0.07] bg-[#141418] px-3 py-1.5">
                    <span className="text-zinc-500">MCap: </span>
                    <strong className="text-zinc-200">
                      {formatUsdCompact(topPool.marketCapUsd)}
                    </strong>
                  </div>
                )}
            </div>
          </div>

          <PriceSparkline candles={ohlcv} />

          {/* 24h Buy vs Sell Pressure Bar */}
          <div className="rounded-xl border border-white/[0.07] bg-[#141418] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-zinc-300">
                24h Buy vs. Sell Pressure
              </span>
              <div className="flex items-center gap-3 tabular-nums font-semibold">
                <span className="text-emerald-400">
                  {buys.toLocaleString()} Buys ({buyPct}%)
                </span>
                <span className="text-rose-400">
                  {sells.toLocaleString()} Sells ({100 - buyPct}%)
                </span>
              </div>
            </div>

            <div className="h-2 w-full rounded-full bg-rose-500/25 overflow-hidden flex">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 transition-all"
                style={{ width: `${buyPct}%` }}
              />
            </div>

            {recentTrades.anomalousCount > 0 && (
              <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
                {recentTrades.anomalousCount} of the last {recentTrades.count}{" "}
                trades were flagged as anomalous.
              </p>
            )}
          </div>
        </section>

        {/* Right (4 cols): Plain-English Safety & On-Chain Feed */}
        <section className="lg:col-span-4 rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                On-Chain Feed
              </span>
              <h3 className="text-lg font-bold tracking-tight text-zinc-50 mt-0.5">
                Plain-English Safety Checks
              </h3>
            </div>

            {/* Fintech Activity Feed Rows */}
            <div className="space-y-2.5">
              {/* Row 1: Mint Authority */}
              <div className="rounded-xl border border-white/[0.07] bg-[#141418] p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-8 w-8 shrink-0 rounded-lg border flex items-center justify-center ${
                      hasMintAuthority && !isWrappedSol
                        ? "bg-amber-500/15 border-amber-500/25 text-amber-400"
                        : "bg-emerald-500/15 border-emerald-500/25 text-emerald-400"
                    }`}
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 8v8M8 12h8" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-200 truncate">
                      Mint Authority
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      Can creators print more?
                    </div>
                  </div>
                </div>
                <span
                  className={`shrink-0 text-xs font-semibold ${
                    hasMintAuthority && !isWrappedSol
                      ? "text-amber-400"
                      : "text-emerald-400"
                  }`}
                >
                  {hasMintAuthority && !isWrappedSol ? "Yes" : "Disabled"}
                </span>
              </div>

              {/* Row 2: Freeze Authority */}
              <div className="rounded-xl border border-white/[0.07] bg-[#141418] p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-8 w-8 shrink-0 rounded-lg border flex items-center justify-center ${
                      hasFreezeAuthority && !isWrappedSol
                        ? "bg-amber-500/15 border-amber-500/25 text-amber-400"
                        : "bg-emerald-500/15 border-emerald-500/25 text-emerald-400"
                    }`}
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-200 truncate">
                      Freeze Authority
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      Can tokens be frozen?
                    </div>
                  </div>
                </div>
                <span
                  className={`shrink-0 text-xs font-semibold ${
                    hasFreezeAuthority && !isWrappedSol
                      ? "text-amber-400"
                      : "text-emerald-400"
                  }`}
                >
                  {hasFreezeAuthority && !isWrappedSol ? "Yes" : "Disabled"}
                </span>
              </div>

              {/* Row 3: Top-10 Holder Share */}
              <div className="rounded-xl border border-white/[0.07] bg-[#141418] p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-8 w-8 shrink-0 rounded-lg border border-white/10 bg-zinc-800/80 text-zinc-300 flex items-center justify-center">
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-200 truncate">
                      Top-10 Holder Share
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {isWrappedSol
                        ? "Wrapped native SOL"
                        : "Live supply concentration"}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-semibold text-zinc-200 tabular-nums">
                  {isWrappedSol
                    ? "Native"
                    : top10Pct !== null
                    ? `${top10Pct.toFixed(1)}%`
                    : "N/A"}
                </span>
              </div>

              {/* Row 4: Pool Age */}
              <div className="rounded-xl border border-white/[0.07] bg-[#141418] p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="h-8 w-8 shrink-0 rounded-lg border border-white/10 bg-zinc-800/80 text-zinc-300 flex items-center justify-center">
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-200 truncate">
                      Top Pool Age
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate">
                      {topPool?.dexName || "DEX pool history"}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-semibold text-zinc-200 tabular-nums">
                  {formatPoolAge(topPool?.ageDays)}
                </span>
              </div>
            </div>

            {/* Plain-English Reasons Feed */}
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold text-zinc-300">
                What this means for you
              </div>
              <ul className="space-y-2 text-xs text-zinc-400 leading-relaxed">
                {derivedAnalysis.reasons.map((reason, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${verdictMeta.dotClass}`}
                    />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p className="text-[11px] text-zinc-500 pt-3 border-t border-white/[0.06]">
            Live Solana RPC mint check + CoinGecko on-chain data.
          </p>
        </section>
      </div>

      {/* Bottom Exit Simulator Strip ($100, $1,000, $10,000 Exit) */}
      <section aria-label="Exit size liquidity simulator" className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Exit Simulator — Estimated Cash-Out by Trade Size
          </h3>
          <span className="text-[11px] text-zinc-500">
            Constant-product AMM estimate
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {derivedAnalysis.depthTiers.map((tier) => {
            const slip = tier.estimatedSlippagePct;
            const keepRatio =
              slip !== null ? Math.max(0, Math.min(100, 100 - slip)) : 0;

            const pillClass =
              slip === null
                ? "bg-zinc-800 text-zinc-400 border-white/10"
                : slip >= 15
                ? "bg-rose-500/15 text-rose-400 border-rose-500/25"
                : slip >= 3
                ? "bg-amber-500/15 text-amber-400 border-amber-500/25"
                : "bg-emerald-500/15 text-emerald-400 border-emerald-500/25";

            const fillClass =
              slip === null
                ? "bg-zinc-700"
                : slip >= 15
                ? "bg-gradient-to-r from-rose-600 to-rose-400"
                : slip >= 3
                ? "bg-gradient-to-r from-amber-600 to-amber-400"
                : "bg-gradient-to-r from-emerald-600 to-emerald-400";

            return (
              <div
                key={tier.targetUsd}
                className="rounded-2xl border border-white/[0.08] bg-[#111114] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-400 tabular-nums">
                    {formatUsdCompact(tier.targetUsd)} Exit
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${pillClass}`}
                  >
                    {slip !== null ? `-${slip.toFixed(2)}% slip` : "No pool"}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-bold tracking-tight text-zinc-50 tabular-nums">
                    {slip !== null
                      ? formatUsd(tier.estimatedRealizableUsd)
                      : "—"}
                  </span>
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {slip !== null
                      ? `${keepRatio.toFixed(1)}% retained`
                      : "Unavailable"}
                  </span>
                </div>

                <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${fillClass}`}
                    style={{ width: `${keepRatio}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Warnings */}
      {result.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          <strong>Heads up:</strong> {result.warnings.join(" ")}
        </div>
      )}

      {/* Mandatory Disclaimer */}
      <p className="text-center text-xs text-zinc-500 pt-1">
        Cash-out estimates and safety verdicts are TrueWorth&apos;s own
        calculations—not CoinGecko scores and not financial advice.
      </p>
    </div>
  );
}
