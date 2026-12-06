"use client";

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { formatUsd, formatUsdCompact } from "@/lib/format";
import { WRAPPED_SOL_MINT_CLIENT } from "@/lib/constants";
import type {
  DiscoverResponse,
  DiscoverToken,
  TokenCheckResponse,
} from "@/lib/types";
import { TokenAvatar } from "./TokenAvatar";
import { TokenResultCards } from "./TokenResultCards";
import { WalletCompanion } from "./WalletCompanion";

const subscribeNoop = () => () => {};

export function TrueWorthApp() {
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const [addressInput, setAddressInput] = useState(WRAPPED_SOL_MINT_CLIENT);
  const [amountInput, setAmountInput] = useState("");
  const [discover, setDiscover] = useState<DiscoverResponse | null>(null);
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [result, setResult] = useState<TokenCheckResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function runTokenCheck(mintAddress: string, rawAmount?: string) {
    const trimmed = mintAddress.trim();
    if (!trimmed) {
      setError("Please paste a Solana token mint address first.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({ address: trimmed });
      const cleanedAmount = rawAmount?.trim();
      if (cleanedAmount) {
        const parsed = Number(cleanedAmount);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error(
            "Please enter a positive number for how many tokens you hold."
          );
        }
        params.set("amount", cleanedAmount);
      }

      const res = await fetch(`/api/token-check?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          json?.error || "Could not analyze that Solana token address."
        );
      }
      setResult(json as TokenCheckResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to inspect token."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      const [discoverRes, initialCheckRes] = await Promise.allSettled([
        fetch("/api/discover"),
        fetch(
          `/api/token-check?address=${encodeURIComponent(
            WRAPPED_SOL_MINT_CLIENT
          )}`
        ),
      ]);

      if (
        !cancelled &&
        discoverRes.status === "fulfilled" &&
        discoverRes.value.ok
      ) {
        try {
          const json = (await discoverRes.value.json()) as DiscoverResponse;
          if (!cancelled) setDiscover(json);
        } catch {
          // non-blocking
        }
      }
      if (!cancelled) {
        setDiscoverLoading(false);
      }

      if (!cancelled) {
        if (initialCheckRes.status === "fulfilled") {
          try {
            const json = await initialCheckRes.value.json();
            if (!initialCheckRes.value.ok) {
              throw new Error(
                json?.error || "Could not analyze default SOL token."
              );
            }
            if (!cancelled) setResult(json as TokenCheckResponse);
          } catch (err) {
            if (!cancelled) {
              setError(
                err instanceof Error
                  ? err.message
                  : "Failed to load initial SOL token check."
              );
            }
          }
        } else {
          setError("Failed to load initial SOL token check.");
        }
        setLoading(false);
      }
    }

    loadInitial();

    return () => {
      cancelled = true;
    };
  }, []);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    runTokenCheck(addressInput, amountInput);
  }

  function handleTryToken(token: DiscoverToken) {
    setAddressInput(token.address);
    setAmountInput("");
    runTokenCheck(token.address);
  }

  function handleInspectFromWallet(mintAddress: string, balance?: number) {
    const amtStr =
      balance !== undefined && balance > 0 ? String(balance) : "";
    setAddressInput(mintAddress);
    setAmountInput(amtStr);
    runTokenCheck(mintAddress, amtStr);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const allTryTokens: DiscoverToken[] = discover
    ? [...discover.defaults, ...discover.trending]
    : [];

  return (
    <div className="min-h-screen flex flex-col text-zinc-100">
      {/* Minimal Obsidian Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090b]/80 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-zinc-950 flex items-center justify-center font-bold text-sm shadow-[0_0_20px_rgba(16,185,129,0.3)]">
              TW
            </div>
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-display font-bold text-lg tracking-tight text-white">
                TrueWorth
              </span>
              <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-400" />
                </span>
                Live Solana &amp; CoinGecko Feed
              </span>
            </div>
          </div>

          <div className="trueworth-wallet-wrap shrink-0">
            {mounted ? (
              <WalletMultiButton />
            ) : (
              <div className="h-9 w-36 rounded-xl bg-white/[0.06] animate-pulse" />
            )}
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7">
        {/* Hero Headline + Command-Palette Search */}
        <section className="space-y-6">
          <div className="max-w-3xl space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
              Plain-English Solana Token &amp; Cash-Out Checker
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-[1.12]">
              Know your token&apos;s{" "}
              <span className="bg-gradient-to-r from-emerald-300 via-emerald-400 to-teal-300 bg-clip-text text-transparent">
                real cash-out value
              </span>{" "}
              before you trade.
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 leading-relaxed max-w-2xl">
              Wallets price tokens at the last trade—even when pools are too
              thin to exit. Check real AMM slippage, live mint/freeze controls,
              and 7-day trend in one command.
            </p>
          </div>

          {/* Floating Command-Bar Search Input */}
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl border border-white/[0.11] bg-[#141418]/90 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_48px_rgba(0,0,0,0.45)] p-2.5 sm:p-3"
          >
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
              <div className="flex-1 flex items-center gap-3 rounded-xl bg-[#0b0b0e] border border-white/[0.07] px-3.5 h-12 focus-within:border-emerald-500/50 focus-within:ring-2 focus-within:ring-emerald-500/15 transition">
                <svg
                  className="h-4 w-4 shrink-0 text-zinc-500"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <label htmlFor="mint-address" className="sr-only">
                  Solana token mint address
                </label>
                <input
                  id="mint-address"
                  type="text"
                  required
                  value={addressInput}
                  onChange={(e) => setAddressInput(e.target.value)}
                  placeholder="Paste any Solana token address..."
                  className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none font-mono"
                />
              </div>

              <div className="md:w-52 flex items-center gap-2 rounded-xl bg-[#0b0b0e] border border-white/[0.07] px-3.5 h-12 focus-within:border-emerald-500/50 focus-within:ring-2 focus-within:ring-emerald-500/15 transition">
                <span className="text-[11px] font-medium text-zinc-500 shrink-0">
                  Qty
                </span>
                <label htmlFor="token-amount" className="sr-only">
                  How many tokens do you hold
                </label>
                <input
                  id="token-amount"
                  type="number"
                  step="any"
                  min="0"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="~$100 default"
                  className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none tabular-nums"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="h-12 px-6 rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-500 hover:from-emerald-300 hover:to-emerald-400 text-zinc-950 font-semibold text-sm shadow-[0_0_24px_rgba(16,185,129,0.28)] transition disabled:opacity-60 cursor-pointer shrink-0"
              >
                {loading ? "Checking..." : "Check TrueWorth"}
              </button>
            </div>
          </form>

          {/* Sleek Try-It Pill Chips */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-zinc-500">
              <span className="font-medium text-zinc-400">
                Quick Try · Blue-Chips &amp; Trending Solana Pools
              </span>
              {discoverLoading && <span>Loading live pools...</span>}
            </div>

            <div className="flex flex-wrap gap-2">
              {allTryTokens.map((tok) => {
                const isSelected = result?.address === tok.address;
                return (
                  <button
                    key={tok.address}
                    type="button"
                    onClick={() => handleTryToken(tok)}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      isSelected
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.16)]"
                        : "border-white/[0.08] bg-[#111114] hover:bg-[#19191f] hover:border-white/15 text-zinc-300"
                    }`}
                  >
                    <TokenAvatar
                      imageUrl={tok.imageUrl}
                      symbol={tok.symbol}
                      name={tok.name}
                      size="sm"
                    />
                    <span className="font-semibold text-zinc-100">
                      {tok.symbol}
                    </span>
                    {tok.priceUsd !== null && (
                      <span className="text-zinc-400 tabular-nums">
                        {formatUsd(tok.priceUsd)}
                      </span>
                    )}
                    {tok.reserveInUsd !== null && !tok.isDefault && (
                      <span className="hidden sm:inline text-[11px] text-zinc-500 tabular-nums">
                        · {formatUsdCompact(tok.reserveInUsd)}
                      </span>
                    )}
                    {!tok.isDefault && (
                      <span className="rounded-full bg-white/[0.06] border border-white/[0.08] px-1.5 py-0.2 text-[10px] font-semibold text-zinc-400">
                        Trending
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Connected Wallet Companion */}
        <WalletCompanion onInspectToken={handleInspectFromWallet} />

        {/* Error Alert */}
        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-5 py-4 text-sm text-rose-300"
          >
            <strong className="font-semibold text-rose-200">
              Could not complete check:{" "}
            </strong>
            {error}
          </div>
        )}

        {/* Loading Bento Skeleton */}
        {loading && !result && (
          <div className="space-y-4 animate-pulse">
            <div className="h-20 rounded-2xl bg-[#111114] border border-white/[0.07]" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-8 grid grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="h-32 rounded-2xl bg-[#111114] border border-white/[0.07]" />
                <div className="h-32 rounded-2xl bg-[#111114] border border-white/[0.07]" />
                <div className="h-32 rounded-2xl bg-[#111114] border border-white/[0.07]" />
                <div className="h-32 rounded-2xl bg-[#111114] border border-white/[0.07]" />
              </div>
              <div className="lg:col-span-4 h-32 rounded-2xl bg-[#141418] border border-white/[0.09]" />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-8 h-80 rounded-2xl bg-[#111114] border border-white/[0.07]" />
              <div className="lg:col-span-4 h-80 rounded-2xl bg-[#111114] border border-white/[0.07]" />
            </div>
          </div>
        )}

        {/* Main Bento Results */}
        {result && (
          <div className={loading ? "opacity-60 transition-opacity" : ""}>
            <TokenResultCards result={result} />
          </div>
        )}
      </main>

      {/* Dark Footer with Mandatory Attribution & Disclaimer */}
      <footer className="border-t border-white/[0.08] bg-[#09090b] mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-zinc-300">TrueWorth</span>
            <span className="text-zinc-700">·</span>
            <a
              href="https://www.coingecko.com/en/api/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-200 transition"
            >
              Powered by CoinGecko API
            </a>
            <span className="text-zinc-700">·</span>
            <a
              href="https://www.geckoterminal.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-200 transition"
            >
              On-chain data provided by GeckoTerminal
            </a>
          </div>
          <p className="text-center sm:text-right text-zinc-500">
            Cash-out estimates and safety verdicts are TrueWorth&apos;s own
            calculations—not CoinGecko scores and not financial advice.
          </p>
        </div>
      </footer>
    </div>
  );
}
