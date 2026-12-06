"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import {
  formatTokenAmount,
  formatUsd,
  formatUsdCompact,
  shortenAddress,
} from "@/lib/format";
import { WRAPPED_SOL_MINT_CLIENT } from "@/lib/constants";
import type { LiquidityWarningLevel, WalletScanResponse } from "@/lib/types";
import { TokenAvatar } from "./TokenAvatar";

interface WalletCompanionProps {
  onInspectToken: (mintAddress: string, amount?: number) => void;
}

const WARNING_BADGE: Record<
  LiquidityWarningLevel,
  { label: string; className: string }
> = {
  NONE: {
    label: "Healthy Liquidity",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  LOW_LIQUIDITY: {
    label: "Thin Pool",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
  NO_LIQUIDITY: {
    label: "No Exit Pool",
    className: "bg-rose-50 text-rose-700 border-rose-200",
  },
  UNVERIFIED_PRICE: {
    label: "Unpriced",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

interface WalletScanState {
  address: string;
  data: WalletScanResponse | null;
  error: string | null;
  loading: boolean;
}

export function WalletCompanion({ onInspectToken }: WalletCompanionProps) {
  const { publicKey, connected } = useWallet();
  const [scanState, setScanState] = useState<WalletScanState | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const walletAddress = publicKey?.toBase58() ?? null;

  useEffect(() => {
    if (!connected || !walletAddress) {
      return;
    }

    const targetAddress = walletAddress;
    let cancelled = false;
    async function loadWallet() {
      try {
        const res = await fetch(
          `/api/wallet-scan?address=${encodeURIComponent(targetAddress)}`
        );
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || "Could not scan your wallet.");
        }
        if (!cancelled) {
          setScanState({
            address: targetAddress,
            data: json as WalletScanResponse,
            error: null,
            loading: false,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setScanState({
            address: targetAddress,
            data: null,
            error:
              err instanceof Error
                ? err.message
                : "Could not scan wallet holdings.",
            loading: false,
          });
        }
      }
    }

    loadWallet();
    return () => {
      cancelled = true;
    };
  }, [connected, walletAddress, refreshNonce]);

  if (!connected || !walletAddress) {
    return null;
  }

  const isCurrentWallet = scanState?.address === walletAddress;
  const data = isCurrentWallet ? scanState.data : null;
  const error = isCurrentWallet ? scanState.error : null;
  const loading = !isCurrentWallet || scanState.loading;

  return (
    <section
      aria-label="Connected wallet scan"
      className="rounded-2xl border border-slate-200/90 bg-white shadow-sm p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-600" />
            </span>
            <h2 className="text-lg font-semibold text-slate-900">
              Your Connected Wallet Reality Check
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Wallet {shortenAddress(walletAddress, 6, 4)} · Compares paper
            balance against live DEX pool depth
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (walletAddress) {
              setScanState((prev) =>
                prev && prev.address === walletAddress
                  ? { ...prev, loading: true }
                  : { address: walletAddress, data: null, error: null, loading: true }
              );
            }
            setRefreshNonce((n) => n + 1);
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 transition disabled:opacity-50 cursor-pointer"
        >
          {loading ? "Scanning..." : "Refresh Holdings"}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading && !data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 animate-pulse">
          <div className="h-20 rounded-xl bg-slate-100" />
          <div className="h-20 rounded-xl bg-slate-100" />
          <div className="h-20 rounded-xl bg-slate-100" />
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <p className="text-xs font-medium text-slate-500">
                Total Paper Value
              </p>
              <p className="text-2xl font-bold text-slate-900 mt-1">
                {formatUsd(data.totalPaperValueUsd)}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4">
              <p className="text-xs font-medium text-emerald-800">
                Est. Real Cash-Out Value
              </p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">
                {formatUsd(data.totalEstimatedRealizableUsd)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <p className="text-xs font-medium text-slate-500">
                Liquidity Gap / Flagged
              </p>
              <p className="text-2xl font-bold text-slate-900 mt-1">
                {formatUsd(data.valueAtRiskUsd)}
                <span className="text-xs font-medium text-slate-500 ml-2">
                  ({data.flaggedCount} flagged)
                </span>
              </p>
            </div>
          </div>

          {data.holdings.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">
              No SOL or SPL token balances found in this wallet.
            </p>
          ) : (
            <div className="overflow-x-auto -mx-2 px-2">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-4">Token</th>
                    <th className="py-2.5 pr-4">Balance</th>
                    <th className="py-2.5 pr-4">Paper Value</th>
                    <th className="py-2.5 pr-4">Est. Cash-Out</th>
                    <th className="py-2.5 pr-4">Liquidity Flag</th>
                    <th className="py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.holdings.slice(0, 12).map((h) => {
                    const badge = WARNING_BADGE[h.liquidityWarning.level];
                    const inspectMint =
                      h.tokenProgram === "native"
                        ? WRAPPED_SOL_MINT_CLIENT
                        : h.mint;

                    return (
                      <tr
                        key={`${h.mint}-${h.tokenProgram}`}
                        className="hover:bg-slate-50/70 transition"
                      >
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2.5">
                            <TokenAvatar
                              imageUrl={h.imageUrl}
                              symbol={h.symbol}
                              name={h.name}
                              size="sm"
                            />
                            <div>
                              <div className="font-semibold text-slate-900">
                                {h.symbol}
                              </div>
                              <div className="text-xs text-slate-500 max-w-[140px] truncate">
                                {h.name}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 pr-4 font-medium text-slate-700">
                          {formatTokenAmount(h.balance)}
                        </td>
                        <td className="py-3 pr-4 text-slate-700">
                          {formatUsd(h.paperValueUsd)}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-slate-900">
                          {formatUsd(h.estimatedRealizableUsd)}
                          {h.estimatedSlippagePct !== null &&
                            h.estimatedSlippagePct >= 1 && (
                              <span className="ml-1.5 text-xs font-normal text-amber-700">
                                (-{h.estimatedSlippagePct.toFixed(1)}%)
                              </span>
                            )}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            title={h.liquidityWarning.message}
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          {h.topPoolReserveUsd !== null && (
                            <span className="block text-[11px] text-slate-400 mt-0.5">
                              Pool: {formatUsdCompact(h.topPoolReserveUsd)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onInspectToken(inspectMint, h.balance)
                            }
                            className="inline-flex items-center rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium px-3 py-1.5 transition cursor-pointer"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {data.warnings.length > 0 && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              Note: {data.warnings[0]}
            </p>
          )}
        </>
      )}
    </section>
  );
}
