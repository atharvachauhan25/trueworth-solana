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
    cardBorderClass: string;
    dotClass: string;
  }
> = {
  SAFE: {
    label: "SAFE",
    subtitle: "Passed core liquidity and authority checks.",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    cardBorderClass: "border-emerald-200/80",
    dotClass: "bg-emerald-600",
  },
  CAUTION: {
    label: "CAUTION",
    subtitle: "Some trade-offs or risks worth knowing before buying.",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    cardBorderClass: "border-amber-200/80",
    dotClass: "bg-amber-600",
  },
  HIGH_RISK: {
    label: "HIGH RISK",
    subtitle: "Major liquidity or control red flags detected.",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    cardBorderClass: "border-rose-200/80",
    dotClass: "bg-rose-600",
  },
};

function formatPoolAge(ageDays: number | null | undefined): string {
  if (ageDays === null || ageDays === undefined) return "Age unknown";
  if (ageDays < 1) {
    const hours = Math.max(1, Math.round(ageDays * 24));
    return `${hours} hr${hours === 1 ? "" : "s"} old`;
  }
  const days = Math.floor(ageDays);
  return `${days.toLocaleString()} day${days === 1 ? "" : "s"} old`;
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

  const buys = topPool?.buys24h ?? 0;
  const sells = topPool?.sells24h ?? 0;
  const totalTx = buys + sells;
  const buyPct = totalTx > 0 ? Math.round((buys / totalTx) * 100) : 50;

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
      `Verdict: ${verdictMeta.label}`,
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
    <div className="space-y-6">
      {/* Token Summary Header + Attribution */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <TokenAvatar
            imageUrl={metadata.imageUrl}
            symbol={symbol}
            name={name}
            size="lg"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900">{name}</h2>
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {symbol}
              </span>
              {metadata.gtVerified && (
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Verified
                </span>
              )}
              {onChain?.tokenProgram === "token-2022" && (
                <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                  Token-2022
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1">
              <button
                type="button"
                onClick={handleCopyMint}
                className="font-mono hover:text-slate-900 transition cursor-pointer"
                title="Copy full mint address"
              >
                {shortenAddress(result.address, 6, 6)}{" "}
                <span className="text-emerald-700 font-sans font-medium">
                  {copiedMint ? "Copied!" : "Copy"}
                </span>
              </button>
              <span>·</span>
              <span>
                Spot Price:{" "}
                <strong className="text-slate-800">
                  {formatUsd(derivedAnalysis.spotPriceUsd)}
                </strong>
              </span>
              {metadata.holdersCount !== null && (
                <>
                  <span>·</span>
                  <span>
                    {metadata.holdersCount.toLocaleString()} holders
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:items-end gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 self-start sm:self-end rounded-full border px-3 py-1 text-xs font-bold tracking-wide ${verdictMeta.badgeClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${verdictMeta.dotClass}`} />
            {verdictMeta.label}
          </span>
          <p className="text-[11px] text-slate-500">
            <a
              href="https://www.coingecko.com/en/api/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-slate-300 hover:text-slate-800"
            >
              Powered by CoinGecko API
            </a>{" "}
            ·{" "}
            <a
              href="https://www.geckoterminal.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-slate-300 hover:text-slate-800"
            >
              On-chain data provided by GeckoTerminal
            </a>
          </p>
        </div>
      </div>

      {/* 3 Plain-English Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: Paper Value vs. Real Cash-Out Value */}
        <article className="rounded-2xl border border-slate-200/90 bg-white shadow-sm p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                Cash-Out Reality
              </span>
              <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                Paper Value vs. Real Cash-Out
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Simulating selling{" "}
                <strong className="text-slate-700">
                  {formatTokenAmount(derivedAnalysis.simulatedTokenAmount)}{" "}
                  {symbol}
                </strong>
                {derivedAnalysis.isDefaultReferenceAmount
                  ? " (~$100 sample)"
                  : " (your holding)"}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">
                  Paper Value
                </div>
                <div className="text-xl font-bold text-slate-900 mt-1">
                  {formatUsd(derivedAnalysis.paperValueUsd)}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Wallet display price
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5">
                <div className="text-[11px] font-medium text-emerald-800">
                  Real Cash-Out
                </div>
                <div className="text-xl font-bold text-emerald-700 mt-1">
                  {formatUsd(derivedAnalysis.estimatedRealizableUsd)}
                </div>
                <div className="text-[11px] text-emerald-800/80 mt-0.5">
                  {derivedAnalysis.estimatedSlippagePct !== null
                    ? `-${derivedAnalysis.estimatedSlippagePct.toFixed(
                        2
                      )}% est. slippage`
                    : "No pool price"}
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Top Exit Pool</span>
                <span className="font-semibold text-slate-800 text-right">
                  {topPool ? `${topPool.name}` : "None found"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">DEX & Pool Age</span>
                <span className="font-medium text-slate-700">
                  {topPool
                    ? `${topPool.dexName || "DEX"} · ${formatPoolAge(
                        topPool.ageDays
                      )}`
                    : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Pool Depth</span>
                <span className="font-semibold text-slate-800">
                  {formatUsdCompact(derivedAnalysis.topPoolReserveUsd)}
                </span>
              </div>
            </div>

            {/* Exit Impact Visual Bars ($100, $1,000, $10,000) */}
            <div className="space-y-2.5 pt-1">
              <div className="text-xs font-semibold text-slate-700">
                Cash-Out Impact by Trade Size
              </div>
              {derivedAnalysis.depthTiers.map((tier) => {
                const slip = tier.estimatedSlippagePct;
                const keepPct =
                  slip !== null ? Math.max(0, Math.min(100, 100 - slip)) : 0;
                const barColor =
                  slip === null
                    ? "bg-slate-300"
                    : slip >= 15
                    ? "bg-rose-500"
                    : slip >= 3
                    ? "bg-amber-500"
                    : "bg-emerald-600";

                return (
                  <div key={tier.targetUsd} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">
                        Selling {formatUsdCompact(tier.targetUsd)}
                      </span>
                      <span className="text-slate-600">
                        {slip !== null ? (
                          <>
                            <strong className="text-slate-900">
                              {formatUsd(tier.estimatedRealizableUsd)}
                            </strong>{" "}
                            <span className="text-slate-400">
                              (-{slip.toFixed(1)}%)
                            </span>
                          </>
                        ) : (
                          "No pool"
                        )}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${keepPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
            Estimated using TrueWorth&apos;s constant-product pool formula on
            the deepest pool.
          </p>
        </article>

        {/* Card 2: Plain-English Safety Verdict */}
        <article
          className={`rounded-2xl border ${verdictMeta.cardBorderClass} bg-white shadow-sm p-6 flex flex-col justify-between space-y-5`}
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Safety Check
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                  Plain-English Verdict
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {verdictMeta.subtitle}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${verdictMeta.badgeClass}`}
              >
                {verdictMeta.label}
              </span>
            </div>

            {/* 4 Key Beginner-Friendly Questions */}
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5">
              <div className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Can creators print more tokens?
                </span>
                <span
                  className={`font-semibold ${
                    hasMintAuthority && !isWrappedSol
                      ? "text-amber-700"
                      : "text-emerald-700"
                  }`}
                >
                  {hasMintAuthority && !isWrappedSol
                    ? "Yes (Active)"
                    : "No (Disabled)"}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Can your tokens be frozen?
                </span>
                <span
                  className={`font-semibold ${
                    hasFreezeAuthority && !isWrappedSol
                      ? "text-amber-700"
                      : "text-emerald-700"
                  }`}
                >
                  {hasFreezeAuthority && !isWrappedSol
                    ? "Yes (Active)"
                    : "No (Disabled)"}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">Top-10 Holder Share</span>
                <span className="font-semibold text-slate-800">
                  {isWrappedSol
                    ? "Wrapped Native SOL"
                    : top10Pct !== null
                    ? `${top10Pct.toFixed(1)}%`
                    : "Unavailable"}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">Pool Liquidity & Age</span>
                <span className="font-semibold text-slate-800 text-right">
                  {formatUsdCompact(derivedAnalysis.topPoolReserveUsd)} ·{" "}
                  {formatPoolAge(topPool?.ageDays)}
                </span>
              </div>
            </div>

            {/* Reasons List */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">
                What this means for you
              </div>
              <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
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

          <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
            Verified live via Solana RPC mint inspection + CoinGecko on-chain
            data.
          </p>
        </article>

        {/* Card 3: 7-Day Price Trend & Market Pulse */}
        <article className="rounded-2xl border border-slate-200/90 bg-white shadow-sm p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Market Pulse
              </span>
              <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                7-Day Trend & Activity
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                4-hour candles from the token&apos;s most liquid pool
              </p>
            </div>

            <PriceSparkline candles={ohlcv} />

            {/* 24h Buys vs Sells */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">
                  24h Pool Activity
                </span>
                <span className="text-slate-500">
                  Vol:{" "}
                  <strong className="text-slate-800">
                    {formatUsdCompact(topPool?.volume24hUsd)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-emerald-700">
                  {buys.toLocaleString()} Buys
                </span>
                <span className="text-rose-700">
                  {sells.toLocaleString()} Sells
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-rose-100 overflow-hidden flex">
                <div
                  className="h-full bg-emerald-600"
                  style={{ width: `${buyPct}%` }}
                />
              </div>

              {recentTrades.anomalousCount > 0 && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1 mt-1">
                  {recentTrades.anomalousCount} of the last {recentTrades.count}{" "}
                  trades were flagged as anomalous.
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleCopySummary}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 transition cursor-pointer"
            >
              {copiedSummary
                ? "Copied Shareable Summary!"
                : "Copy Shareable Summary (X / Telegram)"}
            </button>
          </div>
        </article>
      </div>

      {/* Warnings (if RPC or partial upstream warning occurred) */}
      {result.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-800">
          <strong>Heads up:</strong> {result.warnings.join(" ")}
        </div>
      )}

      {/* Mandatory Disclaimer */}
      <p className="text-center text-xs text-slate-500">
        Cash-out estimates and safety verdicts are TrueWorth&apos;s own
        calculations—not CoinGecko scores and not financial advice.
      </p>
    </div>
  );
}
