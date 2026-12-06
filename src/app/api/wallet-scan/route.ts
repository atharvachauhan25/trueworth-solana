import { NextRequest, NextResponse } from "next/server";
import { estimateConstantProductSlippage } from "@/lib/analysis";
import {
  CoinGeckoError,
  fetchCoinGecko,
  toFiniteNumber,
} from "@/lib/coingecko";
import {
  scanWalletOnChain,
  validateSolanaAddress,
  WRAPPED_SOL_MINT,
} from "@/lib/solana";
import type {
  LiquidityWarningLevel,
  TokenProgramVariant,
  WalletHolding,
  WalletScanResponse,
} from "@/lib/types";

interface CgWalletBalanceItem {
  network?: string;
  address?: string;
  token_type?: string;
  name?: string;
  symbol?: string;
  decimals?: number;
  balance_raw?: string;
  balance?: string | null;
  price_usd?: string | null;
  value_usd?: string | null;
  h24_price_change_percentage?: string | null;
  total_reserve_in_usd?: string | null;
}

interface CgWalletBalancesResponse {
  data?: {
    attributes?: {
      balances?: CgWalletBalanceItem[];
    };
  };
}

interface CgMultiTokensResponse {
  data?: Array<{
    id?: string;
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      decimals?: number;
      image_url?: string | null;
      price_usd?: string | null;
      total_reserve_in_usd?: string | null;
    };
    relationships?: {
      top_pools?: {
        data?: Array<{ id?: string; type?: string }>;
      };
    };
  }>;
  included?: Array<{
    id?: string;
    type?: string;
    attributes?: {
      address?: string;
      reserve_in_usd?: string | null;
    };
  }>;
}

const SOL_NATIVE_DUMMY_ADDRESS = "11111111111111111111111111111111";

function buildLiquidityWarning(
  priceUsd: number | null,
  paperValueUsd: number | null,
  reserveUsd: number | null,
  slippagePct: number | null
): { level: LiquidityWarningLevel; message: string } {
  if (priceUsd === null || priceUsd <= 0) {
    return {
      level: "UNVERIFIED_PRICE",
      message: "No reliable USD market price found — cannot verify cash-out value.",
    };
  }
  if (reserveUsd === null || reserveUsd <= 0) {
    return {
      level: "NO_LIQUIDITY",
      message:
        "No active DEX pool liquidity found — this token may not be sellable.",
    };
  }
  if (reserveUsd < 10_000 || (slippagePct !== null && slippagePct >= 15)) {
    const reserveLabel =
      reserveUsd >= 1_000
        ? `$${(reserveUsd / 1_000).toFixed(1)}K`
        : `$${reserveUsd.toFixed(0)}`;
    const slipLabel = slippagePct !== null ? `${slippagePct.toFixed(1)}%` : "high";
    const valueNote =
      paperValueUsd !== null && paperValueUsd < 1
        ? " (tiny balance, though pool itself is very thin)"
        : "";
    return {
      level: "LOW_LIQUIDITY",
      message: `Thin pool liquidity (${reserveLabel}) — cashing out this full balance loses ~${slipLabel} to slippage${valueNote}.`,
    };
  }
  return {
    level: "NONE",
    message: "Healthy DEX pool liquidity for your holding size.",
  };
}

export async function GET(req: NextRequest) {
  const rawAddress = req.nextUrl.searchParams.get("address");
  const walletPubkey = validateSolanaAddress(rawAddress);

  if (!walletPubkey) {
    return NextResponse.json(
      {
        error:
          "Invalid or missing Solana wallet address. Provide a valid base58 wallet public key.",
      },
      { status: 400 }
    );
  }

  const address = walletPubkey.toBase58();
  const warnings: string[] = [];

  const [onChainRes, cgWalletRes] = await Promise.allSettled([
    scanWalletOnChain(walletPubkey),
    fetchCoinGecko<CgWalletBalancesResponse>(
      `/onchain/wallets/${address}/balances?networks=solana&per_page=100`,
      { allowNotFound: true, ttlMs: 20_000 }
    ),
  ]);

  if (
    cgWalletRes.status === "rejected" &&
    cgWalletRes.reason instanceof CoinGeckoError &&
    cgWalletRes.reason.code === "CONFIG_ERROR"
  ) {
    return NextResponse.json(
      { error: cgWalletRes.reason.message },
      { status: 500 }
    );
  }

  const onChain =
    onChainRes.status === "fulfilled"
      ? onChainRes.value
      : {
          solBalance: null,
          tokens: [],
          warnings: ["Solana RPC wallet lookup failed."],
        };
  warnings.push(...onChain.warnings);

  const cgBalances =
    cgWalletRes.status === "fulfilled"
      ? cgWalletRes.value?.data?.attributes?.balances ?? []
      : [];
  if (cgWalletRes.status === "rejected") {
    warnings.push(
      cgWalletRes.reason instanceof Error
        ? `CoinGecko wallet balances fallback: ${cgWalletRes.reason.message}`
        : "CoinGecko wallet balances unavailable; using on-chain RPC balances."
    );
  }

  const cgByMint = new Map<string, CgWalletBalanceItem>();
  let cgNativeSol: CgWalletBalanceItem | null = null;

  for (const item of cgBalances) {
    if (item.token_type === "native") {
      cgNativeSol = item;
      continue;
    }
    if (item.address) {
      cgByMint.set(item.address, item);
    }
  }

  // Gather mint addresses to enrich via CoinGecko /tokens/multi (max 50 per call)
  const mintSet = new Set<string>();
  mintSet.add(WRAPPED_SOL_MINT);
  for (const tok of onChain.tokens) {
    mintSet.add(tok.mint);
  }
  for (const mint of cgByMint.keys()) {
    mintSet.add(mint);
  }

  const allMints = Array.from(mintSet).slice(0, 50);
  if (mintSet.size > 50) {
    warnings.push(
      `Wallet holds ${mintSet.size} unique tokens; liquidity lookup enriched the top 50.`
    );
  }

  const multiTokenMap = new Map<
    string,
    {
      name: string | null;
      symbol: string | null;
      decimals: number | null;
      imageUrl: string | null;
      priceUsd: number | null;
      totalReserveInUsd: number | null;
      topPoolReserveUsd: number | null;
    }
  >();

  if (allMints.length > 0) {
    try {
      const multiResp = await fetchCoinGecko<CgMultiTokensResponse>(
        `/onchain/networks/solana/tokens/multi/${allMints.join(",")}?include=top_pools`,
        { allowNotFound: true, ttlMs: 20_000 }
      );

      const poolReservesById = new Map<string, number>();
      for (const inc of multiResp?.included ?? []) {
        if (inc.type === "pool" && inc.id) {
          const reserve = toFiniteNumber(inc.attributes?.reserve_in_usd);
          if (reserve !== null) {
            poolReservesById.set(inc.id, reserve);
          }
        }
      }

      for (const item of multiResp?.data ?? []) {
        const attr = item.attributes ?? {};
        const mintAddr = attr.address;
        if (!mintAddr) continue;

        let topPoolReserveUsd: number | null = null;
        const topPoolIds = item.relationships?.top_pools?.data ?? [];
        for (const tp of topPoolIds) {
          if (!tp.id) continue;
          const r = poolReservesById.get(tp.id);
          if (r !== undefined && (topPoolReserveUsd === null || r > topPoolReserveUsd)) {
            topPoolReserveUsd = r;
          }
        }

        multiTokenMap.set(mintAddr, {
          name: attr.name ?? null,
          symbol: attr.symbol ?? null,
          decimals: typeof attr.decimals === "number" ? attr.decimals : null,
          imageUrl: attr.image_url ?? null,
          priceUsd: toFiniteNumber(attr.price_usd),
          totalReserveInUsd: toFiniteNumber(attr.total_reserve_in_usd),
          topPoolReserveUsd,
        });
      }
    } catch (err) {
      if (err instanceof CoinGeckoError && err.code === "CONFIG_ERROR") {
        return NextResponse.json({ error: err.message }, { status: 500 });
      }
      warnings.push(
        err instanceof Error
          ? `Token metadata/pool enrichment failed: ${err.message}`
          : "Token metadata/pool enrichment failed."
      );
    }
  }

  const holdings: WalletHolding[] = [];

  // Native SOL entry
  const effectiveSolBalance =
    onChain.solBalance ??
    toFiniteNumber(cgNativeSol?.balance) ??
    (cgNativeSol?.balance_raw
      ? Number(cgNativeSol.balance_raw) / 1e9
      : 0);
  const wsolInfo = multiTokenMap.get(WRAPPED_SOL_MINT);
  const solPriceUsd =
    toFiniteNumber(cgNativeSol?.price_usd) ?? wsolInfo?.priceUsd ?? null;
  const solTopPoolReserve =
    wsolInfo?.topPoolReserveUsd ??
    wsolInfo?.totalReserveInUsd ??
    toFiniteNumber(cgNativeSol?.total_reserve_in_usd) ??
    null;

  if (effectiveSolBalance > 0) {
    const solPaperValue =
      solPriceUsd !== null
        ? Number((effectiveSolBalance * solPriceUsd).toFixed(2))
        : null;
    const solSlip =
      solPaperValue !== null
        ? estimateConstantProductSlippage(solPaperValue, solTopPoolReserve)
        : null;
    const solWarning = buildLiquidityWarning(
      solPriceUsd,
      solPaperValue,
      solTopPoolReserve,
      solSlip?.slippagePct ?? null
    );

    holdings.push({
      mint: SOL_NATIVE_DUMMY_ADDRESS,
      symbol: "SOL",
      name: "Solana",
      decimals: 9,
      imageUrl: wsolInfo?.imageUrl ?? null,
      tokenProgram: "native",
      balance: Number(effectiveSolBalance.toFixed(6)),
      balanceRaw: Math.round(effectiveSolBalance * 1e9).toString(),
      priceUsd: solPriceUsd,
      paperValueUsd: solPaperValue,
      estimatedRealizableUsd: solSlip?.realizableUsd ?? null,
      estimatedSlippagePct: solSlip?.slippagePct ?? null,
      topPoolReserveUsd: solTopPoolReserve,
      totalReserveInUsd:
        wsolInfo?.totalReserveInUsd ??
        toFiniteNumber(cgNativeSol?.total_reserve_in_usd),
      h24PriceChangePct: toFiniteNumber(
        cgNativeSol?.h24_price_change_percentage
      ),
      liquidityWarning: solWarning,
    });
  }

  // Merge SPL / Token-2022 tokens (prefer live RPC balances, include CG-only if RPC failed)
  const seenMints = new Set<string>();
  const tokenSources: Array<{
    mint: string;
    balance: number;
    balanceRaw: string;
    decimals: number;
    tokenProgram: TokenProgramVariant;
  }> = [];

  for (const t of onChain.tokens) {
    seenMints.add(t.mint);
    tokenSources.push({
      mint: t.mint,
      balance: t.uiAmount,
      balanceRaw: t.amountRaw,
      decimals: t.decimals,
      tokenProgram: t.tokenProgram,
    });
  }

  if (onChainRes.status === "rejected" || onChain.tokens.length === 0) {
    for (const [mint, cgItem] of cgByMint.entries()) {
      if (seenMints.has(mint)) continue;
      const dec = cgItem.decimals ?? 0;
      const bal =
        toFiniteNumber(cgItem.balance) ??
        (cgItem.balance_raw ? Number(cgItem.balance_raw) / 10 ** dec : 0);
      if (bal <= 0) continue;
      seenMints.add(mint);
      tokenSources.push({
        mint,
        balance: bal,
        balanceRaw: cgItem.balance_raw ?? "0",
        decimals: dec,
        tokenProgram: "spl-token",
      });
    }
  }

  for (const src of tokenSources) {
    const cgWalletItem = cgByMint.get(src.mint);
    const multi = multiTokenMap.get(src.mint);

    const priceUsd =
      multi?.priceUsd ?? toFiniteNumber(cgWalletItem?.price_usd) ?? null;
    const totalReserveInUsd =
      multi?.totalReserveInUsd ??
      toFiniteNumber(cgWalletItem?.total_reserve_in_usd) ??
      null;
    const topPoolReserveUsd =
      multi?.topPoolReserveUsd ?? totalReserveInUsd ?? null;

    const paperValueUsd =
      priceUsd !== null ? Number((src.balance * priceUsd).toFixed(2)) : null;

    const slip =
      paperValueUsd !== null
        ? estimateConstantProductSlippage(paperValueUsd, topPoolReserveUsd)
        : null;

    const liquidityWarning = buildLiquidityWarning(
      priceUsd,
      paperValueUsd,
      topPoolReserveUsd,
      slip?.slippagePct ?? null
    );

    holdings.push({
      mint: src.mint,
      symbol:
        multi?.symbol ??
        cgWalletItem?.symbol ??
        `${src.mint.slice(0, 4)}…${src.mint.slice(-4)}`,
      name: multi?.name ?? cgWalletItem?.name ?? "Unknown SPL Token",
      decimals: src.decimals,
      imageUrl: multi?.imageUrl ?? null,
      tokenProgram: src.tokenProgram,
      balance: src.balance,
      balanceRaw: src.balanceRaw,
      priceUsd,
      paperValueUsd,
      estimatedRealizableUsd: slip?.realizableUsd ?? null,
      estimatedSlippagePct: slip?.slippagePct ?? null,
      topPoolReserveUsd,
      totalReserveInUsd,
      h24PriceChangePct: toFiniteNumber(
        cgWalletItem?.h24_price_change_percentage
      ),
      liquidityWarning,
    });
  }

  holdings.sort((a, b) => (b.paperValueUsd ?? -1) - (a.paperValueUsd ?? -1));

  const totalPaperValueUsd = Number(
    holdings
      .reduce((acc, h) => acc + (h.paperValueUsd ?? 0), 0)
      .toFixed(2)
  );
  const totalEstimatedRealizableUsd = Number(
    holdings
      .reduce((acc, h) => acc + (h.estimatedRealizableUsd ?? 0), 0)
      .toFixed(2)
  );
  const valueAtRiskUsd = Number(
    Math.max(0, totalPaperValueUsd - totalEstimatedRealizableUsd).toFixed(2)
  );
  const flaggedCount = holdings.filter(
    (h) => h.liquidityWarning.level !== "NONE"
  ).length;

  const payload: WalletScanResponse = {
    address,
    solBalance: Number(effectiveSolBalance.toFixed(6)),
    totalPaperValueUsd,
    totalEstimatedRealizableUsd,
    valueAtRiskUsd,
    holdingsCount: holdings.length,
    flaggedCount,
    holdings,
    warnings,
    scannedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload, { status: 200 });
}
