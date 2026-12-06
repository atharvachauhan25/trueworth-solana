"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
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

      if (!cancelled && discoverRes.status === "fulfilled" && discoverRes.value.ok) {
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
    <div className="min-h-screen flex flex-col bg-[#f8fafc] text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-base shadow-sm">
              TW
            </div>
            <div>
              <span className="font-display font-bold text-lg tracking-tight text-slate-900">
                TrueWorth
              </span>
              <span className="hidden sm:inline-block text-xs text-slate-500 ml-2.5 border-l border-slate-200 pl-2.5">
                Plain-English Solana Token &amp; Cash-Out Checker
              </span>
            </div>
          </div>

          <div className="trueworth-wallet-wrap shrink-0">
            {mounted ? (
              <WalletMultiButton />
            ) : (
              <div className="h-10 w-36 rounded-xl bg-slate-200/70 animate-pulse" />
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Hero & Search Card */}
        <section className="rounded-3xl border border-slate-200/90 bg-white shadow-sm p-6 sm:p-8 space-y-6">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
              No jargon · Live Solana RPC + DEX Liquidity Check
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900">
              See what your Solana token is{" "}
              <span className="text-emerald-600">really worth</span> if you cash
              out today.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Wallets show &ldquo;paper value&rdquo; using spot price—even when
              a pool is too shallow to sell. Check real cash-out slippage and
              plain-English safety risks in one click.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            className="grid grid-cols-1 md:grid-cols-12 gap-3"
          >
            <div className="md:col-span-6">
              <label
                htmlFor="mint-address"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Solana Token Address
              </label>
              <input
                id="mint-address"
                type="text"
                required
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                placeholder="Paste any Solana token address..."
                className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 font-mono"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="token-amount"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                How many tokens do you hold?
              </label>
              <input
                id="token-amount"
                type="number"
                step="any"
                min="0"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Optional (~$100 default)"
                className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <div className="md:col-span-3 flex items-end">
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm shadow-sm transition disabled:opacity-60 cursor-pointer"
              >
                {loading ? "Checking..." : "Check TrueWorth"}
              </button>
            </div>
          </form>

          {/* 1-Click Try-It Chips */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold text-slate-700">
                Try a token in 1 click (Popular &amp; Trending on Solana):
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
                        ? "border-emerald-600 bg-emerald-50 text-emerald-800 shadow-xs"
                        : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                    }`}
                  >
                    <TokenAvatar
                      imageUrl={tok.imageUrl}
                      symbol={tok.symbol}
                      name={tok.name}
                      size="sm"
                    />
                    <span className="font-semibold">{tok.symbol}</span>
                    {tok.priceUsd !== null && (
                      <span className="text-slate-500">
                        {formatUsd(tok.priceUsd)}
                      </span>
                    )}
                    {tok.reserveInUsd !== null && !tok.isDefault && (
                      <span className="hidden sm:inline text-[11px] text-slate-400">
                        · {formatUsdCompact(tok.reserveInUsd)} liq
                      </span>
                    )}
                    {!tok.isDefault && (
                      <span className="rounded bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600">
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
            className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
          >
            <strong className="font-semibold">Could not complete check: </strong>
            {error}
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && !result && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 animate-pulse">
            <div className="h-80 rounded-2xl bg-white border border-slate-200" />
            <div className="h-80 rounded-2xl bg-white border border-slate-200" />
            <div className="h-80 rounded-2xl bg-white border border-slate-200" />
          </div>
        )}

        {/* Main 3-Card Results View */}
        {result && (
          <div className={loading ? "opacity-60 transition-opacity" : ""}>
            <TokenResultCards result={result} />
          </div>
        )}
      </main>

      {/* Footer with Mandatory Attribution & Disclaimer */}
      <footer className="border-t border-slate-200/80 bg-white mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700">TrueWorth</span>
            <span>·</span>
            <a
              href="https://www.coingecko.com/en/api/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-slate-300 hover:text-slate-900"
            >
              Powered by CoinGecko API
            </a>
            <span>·</span>
            <a
              href="https://www.geckoterminal.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-slate-300 hover:text-slate-900"
            >
              On-chain data provided by GeckoTerminal
            </a>
          </div>
          <p className="text-center sm:text-right text-slate-400">
            Cash-out estimates and safety verdicts are TrueWorth&apos;s own
            calculations—not CoinGecko scores and not financial advice.
          </p>
        </div>
      </footer>
    </div>
  );
}
