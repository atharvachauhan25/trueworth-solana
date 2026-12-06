import { NextRequest, NextResponse } from "next/server";
import { computeDerivedAnalysis } from "@/lib/analysis";
import {
  CoinGeckoError,
  fetchCoinGecko,
  toFiniteNumber,
} from "@/lib/coingecko";
import { analyzeMintOnChain, validateSolanaAddress } from "@/lib/solana";
import type {
  OhlcvCandle,
  PoolSummary,
  TokenCheckResponse,
  TradeSample,
} from "@/lib/types";

interface CgTokenInfoResponse {
  data?: {
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      decimals?: number;
      image_url?: string | null;
      image?: { small?: string; large?: string; thumb?: string };
      coingecko_coin_id?: string | null;
      websites?: string[];
      gt_score?: number | null;
      gt_verified?: boolean;
      holders?: {
        count?: number | null;
        distribution_percentage?: { top_10?: string | number | null };
      };
      mint_authority?: string | null;
      freeze_authority?: string | null;
      is_honeypot?: string | boolean | null;
      is_nsfw?: boolean;
      developer_holding_percentage?: string | number | null;
      launchpad_details?: { completed?: boolean } | null;
    };
  };
}

interface CgIncludedItem {
  id: string;
  type: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
  };
}

interface CgPoolItem {
  id: string;
  attributes?: {
    address?: string;
    name?: string;
    pool_created_at?: string;
    token_price_usd?: string | null;
    base_token_price_usd?: string | null;
    quote_token_price_usd?: string | null;
    fdv_usd?: string | null;
    market_cap_usd?: string | null;
    reserve_in_usd?: string | null;
    volume_usd?: { h24?: string | null };
    price_change_percentage?: { h24?: string | null };
    transactions?: { h24?: { buys?: number; sells?: number } };
    sentiment_vote_positive_percentage?: number | null;
    community_sus_report?: number | null;
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

interface CgPoolsResponse {
  data?: CgPoolItem[];
  included?: CgIncludedItem[];
}

interface CgOhlcvResponse {
  data?: {
    attributes?: {
      ohlcv_list?: Array<[number, number, number, number, number, number]>;
    };
  };
}

interface CgTradesResponse {
  data?: Array<{
    attributes?: {
      tx_hash?: string;
      kind?: string;
      volume_in_usd?: string;
      price_from_in_usd?: string;
      price_to_in_usd?: string;
      from_token_address?: string;
      to_token_address?: string;
      block_timestamp?: string;
      is_anomalous?: boolean;
      pool_address?: string;
      pool_dex?: string;
    };
  }>;
}

function parsePoolSummaries(
  poolsResp: CgPoolsResponse | null,
  queriedAddress: string
): PoolSummary[] {
  if (!poolsResp?.data || !Array.isArray(poolsResp.data)) return [];

  const includedMap = new Map<string, CgIncludedItem>();
  for (const item of poolsResp.included ?? []) {
    includedMap.set(`${item.type}:${item.id}`, item);
  }

  const nowMs = Date.now();
  const summaries: PoolSummary[] = poolsResp.data.map((pool) => {
    const attr = pool.attributes ?? {};
    const baseId = pool.relationships?.base_token?.data?.id;
    const quoteId = pool.relationships?.quote_token?.data?.id;
    const dexId = pool.relationships?.dex?.data?.id ?? null;

    const baseToken = baseId ? includedMap.get(`token:${baseId}`) : undefined;
    const quoteToken = quoteId
      ? includedMap.get(`token:${quoteId}`)
      : undefined;
    const dex = dexId ? includedMap.get(`dex:${dexId}`) : undefined;

    const baseAddr = baseToken?.attributes?.address ?? null;
    const quoteAddr = quoteToken?.attributes?.address ?? null;

    let tokenPriceUsd = toFiniteNumber(attr.token_price_usd);
    if (tokenPriceUsd === null) {
      if (baseAddr === queriedAddress) {
        tokenPriceUsd = toFiniteNumber(attr.base_token_price_usd);
      } else if (quoteAddr === queriedAddress) {
        tokenPriceUsd = toFiniteNumber(attr.quote_token_price_usd);
      }
    }

    const createdAt = attr.pool_created_at ?? null;
    let ageDays: number | null = null;
    if (createdAt) {
      const createdMs = Date.parse(createdAt);
      if (Number.isFinite(createdMs)) {
        ageDays = Number(
          Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60 * 24)).toFixed(2)
        );
      }
    }

    return {
      address: attr.address ?? pool.id,
      name: attr.name ?? "Unknown Pool",
      dexName: dex?.attributes?.name ?? dexId,
      dexId,
      createdAt,
      ageDays,
      tokenPriceUsd,
      reserveInUsd: toFiniteNumber(attr.reserve_in_usd) ?? 0,
      volume24hUsd: toFiniteNumber(attr.volume_usd?.h24),
      fdvUsd: toFiniteNumber(attr.fdv_usd),
      marketCapUsd: toFiniteNumber(attr.market_cap_usd),
      priceChange24hPct: toFiniteNumber(attr.price_change_percentage?.h24),
      buys24h: attr.transactions?.h24?.buys ?? null,
      sells24h: attr.transactions?.h24?.sells ?? null,
      sentimentPositivePct:
        typeof attr.sentiment_vote_positive_percentage === "number"
          ? attr.sentiment_vote_positive_percentage
          : null,
      communitySusReports:
        typeof attr.community_sus_report === "number"
          ? attr.community_sus_report
          : null,
      baseTokenAddress: baseAddr,
      baseTokenSymbol: baseToken?.attributes?.symbol ?? null,
      quoteTokenAddress: quoteAddr,
      quoteTokenSymbol: quoteToken?.attributes?.symbol ?? null,
    };
  });

  return summaries.sort((a, b) => {
    const aIsBase = a.baseTokenAddress === queriedAddress && a.reserveInUsd >= 10_000 ? 1 : 0;
    const bIsBase = b.baseTokenAddress === queriedAddress && b.reserveInUsd >= 10_000 ? 1 : 0;
    if (aIsBase !== bIsBase) return bIsBase - aIsBase;

    const aMature = (a.ageDays === null || a.ageDays >= 3) && (a.volume24hUsd ?? 0) >= 1_000 ? 1 : 0;
    const bMature = (b.ageDays === null || b.ageDays >= 3) && (b.volume24hUsd ?? 0) >= 1_000 ? 1 : 0;
    if (aMature !== bMature) return bMature - aMature;

    return b.reserveInUsd - a.reserveInUsd;
  });
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const rawAddress = searchParams.get("address");
  const rawAmount = searchParams.get("amount");

  const mintPubkey = validateSolanaAddress(rawAddress);
  if (!mintPubkey) {
    return NextResponse.json(
      {
        error:
          "Invalid or missing Solana token mint address. Please provide a valid base58 SPL mint public key.",
      },
      { status: 400 }
    );
  }

  let requestedAmount: number | null = null;
  if (rawAmount !== null && rawAmount.trim() !== "") {
    const parsedAmount = Number(rawAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return NextResponse.json(
        {
          error:
            "Invalid 'amount' query parameter. Provide a positive finite token quantity.",
        },
        { status: 400 }
      );
    }
    requestedAmount = parsedAmount;
  }

  const address = mintPubkey.toBase58();
  const warnings: string[] = [];

  const [onChainRes, infoRes, poolsRes, ohlcvRes, tradesRes] =
    await Promise.allSettled([
      analyzeMintOnChain(mintPubkey),
      fetchCoinGecko<CgTokenInfoResponse>(
        `/onchain/networks/solana/tokens/${address}/info`,
        { allowNotFound: true, ttlMs: 30_000 }
      ),
      fetchCoinGecko<CgPoolsResponse>(
        `/onchain/networks/solana/tokens/${address}/pools?include=base_token,quote_token,dex`,
        { allowNotFound: true, ttlMs: 20_000 }
      ),
      fetchCoinGecko<CgOhlcvResponse>(
        `/onchain/networks/solana/tokens/${address}/ohlcv/hour?aggregate=4&limit=42`,
        { allowNotFound: true, ttlMs: 30_000 }
      ),
      fetchCoinGecko<CgTradesResponse>(
        `/onchain/networks/solana/tokens/${address}/trades?per_page=30`,
        { allowNotFound: true, ttlMs: 15_000 }
      ),
    ]);

  // Surface fatal CoinGecko config or rate-limit errors if all CoinGecko calls failed with them
  const cgResults = [infoRes, poolsRes, ohlcvRes, tradesRes];
  const cgErrors = cgResults
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((r) => r.reason);

  const configErr = cgErrors.find(
    (e): e is CoinGeckoError =>
      e instanceof CoinGeckoError && e.code === "CONFIG_ERROR"
  );
  if (configErr) {
    return NextResponse.json(
      { error: configErr.message },
      { status: 500 }
    );
  }

  if (cgErrors.length === cgResults.length) {
    const rateLimitErr = cgErrors.find(
      (e): e is CoinGeckoError =>
        e instanceof CoinGeckoError && e.code === "RATE_LIMITED"
    );
    if (rateLimitErr) {
      return NextResponse.json(
        { error: rateLimitErr.message },
        { status: 429 }
      );
    }
  }

  const onChainResult =
    onChainRes.status === "fulfilled"
      ? onChainRes.value
      : { analysis: null, warnings: ["Solana RPC mint lookup failed."] };
  warnings.push(...onChainResult.warnings);

  const infoData =
    infoRes.status === "fulfilled" ? infoRes.value?.data?.attributes ?? null : null;
  if (infoRes.status === "rejected") {
    warnings.push(
      infoRes.reason instanceof Error
        ? `CoinGecko token info unavailable: ${infoRes.reason.message}`
        : "CoinGecko token info unavailable."
    );
  }

  const poolsData =
    poolsRes.status === "fulfilled" ? poolsRes.value : null;
  if (poolsRes.status === "rejected") {
    warnings.push(
      poolsRes.reason instanceof Error
        ? `CoinGecko pools unavailable: ${poolsRes.reason.message}`
        : "CoinGecko pools unavailable."
    );
  }

  const ohlcvRaw =
    ohlcvRes.status === "fulfilled"
      ? ohlcvRes.value?.data?.attributes?.ohlcv_list ?? []
      : [];
  if (ohlcvRes.status === "rejected") {
    warnings.push(
      ohlcvRes.reason instanceof Error
        ? `CoinGecko OHLCV chart unavailable: ${ohlcvRes.reason.message}`
        : "CoinGecko OHLCV chart unavailable."
    );
  }

  const tradesRaw =
    tradesRes.status === "fulfilled" ? tradesRes.value?.data ?? [] : [];
  if (tradesRes.status === "rejected") {
    warnings.push(
      tradesRes.reason instanceof Error
        ? `CoinGecko recent trades unavailable: ${tradesRes.reason.message}`
        : "CoinGecko recent trades unavailable."
    );
  }

  if (!onChainResult.analysis && !infoData && (!poolsData?.data || poolsData.data.length === 0)) {
    return NextResponse.json(
      {
        error:
          "Token mint was not found on Solana mainnet or in CoinGecko on-chain pools.",
      },
      { status: 404 }
    );
  }

  const pools = parsePoolSummaries(poolsData, address);
  const topPool = pools[0] ?? null;

  const ohlcv: OhlcvCandle[] = ohlcvRaw
    .filter((row) => Array.isArray(row) && row.length >= 6)
    .map(([timestamp, open, high, low, close, volume]) => ({
      timestamp,
      open,
      high,
      low,
      close,
      volume,
    }))
    .sort((a, b) => a.timestamp - b.timestamp);

  let anomalousCount = 0;
  const tradeSamples: TradeSample[] = tradesRaw.slice(0, 30).map((t) => {
    const attr = t.attributes ?? {};
    const isAnomalous = Boolean(attr.is_anomalous);
    if (isAnomalous) anomalousCount += 1;

    let priceUsd: number | null = null;
    if (attr.from_token_address === address) {
      priceUsd = toFiniteNumber(attr.price_from_in_usd);
    } else if (attr.to_token_address === address) {
      priceUsd = toFiniteNumber(attr.price_to_in_usd);
    }

    return {
      txHash: attr.tx_hash ?? "",
      kind: attr.kind ?? "unknown",
      volumeUsd: toFiniteNumber(attr.volume_in_usd) ?? 0,
      priceUsd,
      timestamp: attr.block_timestamp ?? "",
      isAnomalous,
      poolAddress: attr.pool_address ?? "",
      poolDex: attr.pool_dex ?? "",
    };
  });

  const latestOhlcvClose =
    ohlcv.length > 0 ? ohlcv[ohlcv.length - 1].close : null;
  const spotPriceUsd =
    topPool?.tokenPriceUsd ??
    pools.find((p) => p.tokenPriceUsd !== null)?.tokenPriceUsd ??
    latestOhlcvClose ??
    null;

  const coingeckoTop10Pct = toFiniteNumber(
    infoData?.holders?.distribution_percentage?.top_10
  );

  const metadata: TokenCheckResponse["metadata"] = {
    name: infoData?.name ?? null,
    symbol: infoData?.symbol ?? null,
    decimals: onChainResult.analysis?.decimals ?? infoData?.decimals ?? 0,
    imageUrl:
      infoData?.image?.large ??
      infoData?.image?.small ??
      infoData?.image_url ??
      null,
    coingeckoCoinId: infoData?.coingecko_coin_id ?? null,
    gtScore: typeof infoData?.gt_score === "number" ? infoData.gt_score : null,
    gtVerified: Boolean(infoData?.gt_verified),
    isHoneypot: infoData?.is_honeypot ?? null,
    isNsfw: Boolean(infoData?.is_nsfw),
    websites: Array.isArray(infoData?.websites) ? infoData.websites : [],
    holdersCount:
      typeof infoData?.holders?.count === "number"
        ? infoData.holders.count
        : null,
    coingeckoTop10Pct,
    coingeckoMintAuthority: infoData?.mint_authority ?? null,
    coingeckoFreezeAuthority: infoData?.freeze_authority ?? null,
    developerHoldingPct: toFiniteNumber(infoData?.developer_holding_percentage),
    launchpadCompleted:
      typeof infoData?.launchpad_details?.completed === "boolean"
        ? infoData.launchpad_details.completed
        : null,
  };

  const derivedAnalysis = computeDerivedAnalysis({
    mintAddress: address,
    requestedAmount,
    spotPriceUsd,
    topPool,
    onChain: onChainResult.analysis,
    coingeckoMeta: {
      gtVerified: metadata.gtVerified,
      holdersCount: metadata.holdersCount,
      isHoneypot: metadata.isHoneypot,
      coingeckoTop10Pct: metadata.coingeckoTop10Pct,
      coingeckoMintAuthority: metadata.coingeckoMintAuthority,
      coingeckoFreezeAuthority: metadata.coingeckoFreezeAuthority,
    },
    anomalousTradesCount: anomalousCount,
  });

  const payload: TokenCheckResponse = {
    address,
    metadata,
    onChain: onChainResult.analysis,
    topPool,
    pools,
    ohlcv,
    recentTrades: {
      count: tradeSamples.length,
      anomalousCount,
      samples: tradeSamples,
    },
    derivedAnalysis,
    warnings,
    checkedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload, { status: 200 });
}
