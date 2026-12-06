import { NextResponse } from "next/server";
import {
  CoinGeckoError,
  fetchCoinGecko,
  toFiniteNumber,
} from "@/lib/coingecko";
import type { DiscoverResponse, DiscoverToken } from "@/lib/types";

interface DefaultTokenSeed {
  address: string;
  name: string;
  symbol: string;
}

const DEFAULT_SOLANA_TOKENS: DefaultTokenSeed[] = [
  {
    address: "So11111111111111111111111111111111111111112",
    name: "Wrapped SOL",
    symbol: "SOL",
  },
  {
    address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    name: "USD Coin",
    symbol: "USDC",
  },
  {
    address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    name: "Jupiter",
    symbol: "JUP",
  },
  {
    address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    name: "Bonk",
    symbol: "BONK",
  },
];

interface CgIncludedResource {
  id: string;
  type: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
    image_url?: string | null;
    reserve_in_usd?: string | null;
    volume_usd?: { h24?: string | null };
    price_change_percentage?: { h24?: string | null };
    pool_created_at?: string | null;
  };
  relationships?: {
    dex?: { data?: { id?: string } };
  };
}

interface CgTrendingPoolsResponse {
  data?: Array<{
    id?: string;
    attributes?: {
      address?: string;
      name?: string;
      pool_created_at?: string | null;
      base_token_price_usd?: string | null;
      reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
      price_change_percentage?: { h24?: string | null };
    };
    relationships?: {
      base_token?: { data?: { id?: string } };
      dex?: { data?: { id?: string } };
    };
  }>;
  included?: CgIncludedResource[];
}

interface CgMultiTokensResponse {
  data?: Array<{
    attributes?: {
      address?: string;
      name?: string;
      symbol?: string;
      image_url?: string | null;
      price_usd?: string | null;
      total_reserve_in_usd?: string | null;
      volume_usd?: { h24?: string | null };
    };
    relationships?: {
      top_pools?: { data?: Array<{ id?: string }> };
    };
  }>;
  included?: CgIncludedResource[];
}

function calcAgeDays(createdAt: string | null | undefined): number | null {
  if (!createdAt) return null;
  const ms = Date.parse(createdAt);
  if (!Number.isFinite(ms)) return null;
  return Number(Math.max(0, (Date.now() - ms) / (1000 * 60 * 60 * 24)).toFixed(2));
}

export async function GET() {
  const warnings: string[] = [];
  const defaultAddresses = DEFAULT_SOLANA_TOKENS.map((t) => t.address);
  const defaultAddressSet = new Set(defaultAddresses);

  const [trendingRes, defaultsRes] = await Promise.allSettled([
    fetchCoinGecko<CgTrendingPoolsResponse>(
      "/onchain/networks/solana/trending_pools?include=base_token,quote_token,dex",
      { ttlMs: 60_000 }
    ),
    fetchCoinGecko<CgMultiTokensResponse>(
      `/onchain/networks/solana/tokens/multi/${defaultAddresses.join(",")}?include=top_pools`,
      { ttlMs: 60_000, allowNotFound: true }
    ),
  ]);

  const rejectedReasons = [trendingRes, defaultsRes]
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((r) => r.reason);

  const configErr = rejectedReasons.find(
    (e): e is CoinGeckoError =>
      e instanceof CoinGeckoError && e.code === "CONFIG_ERROR"
  );
  if (configErr) {
    return NextResponse.json({ error: configErr.message }, { status: 500 });
  }

  // Build defaults with live CoinGecko data if available
  const multiByAddress = new Map<string, DiscoverToken>();
  if (defaultsRes.status === "fulfilled" && defaultsRes.value?.data) {
    const includedPools = new Map<string, CgIncludedResource>();
    for (const inc of defaultsRes.value.included ?? []) {
      includedPools.set(`${inc.type}:${inc.id}`, inc);
    }

    for (const item of defaultsRes.value.data) {
      const attr = item.attributes ?? {};
      const addr = attr.address;
      if (!addr) continue;

      const topPoolId = item.relationships?.top_pools?.data?.[0]?.id;
      const topPool = topPoolId
        ? includedPools.get(`pool:${topPoolId}`)
        : undefined;

      multiByAddress.set(addr, {
        address: addr,
        name: attr.name ?? addr,
        symbol: attr.symbol ?? "",
        imageUrl: attr.image_url ?? null,
        priceUsd: toFiniteNumber(attr.price_usd),
        priceChange24hPct: toFiniteNumber(
          topPool?.attributes?.price_change_percentage?.h24
        ),
        volume24hUsd: toFiniteNumber(attr.volume_usd?.h24),
        reserveInUsd:
          toFiniteNumber(topPool?.attributes?.reserve_in_usd) ??
          toFiniteNumber(attr.total_reserve_in_usd),
        poolAddress: topPool?.attributes?.address ?? null,
        dexName: topPool?.relationships?.dex?.data?.id ?? null,
        poolAgeDays: calcAgeDays(topPool?.attributes?.pool_created_at),
        isDefault: true,
      });
    }
  } else if (defaultsRes.status === "rejected") {
    warnings.push(
      defaultsRes.reason instanceof Error
        ? `Could not enrich default tokens: ${defaultsRes.reason.message}`
        : "Could not enrich default tokens."
    );
  }

  const defaults: DiscoverToken[] = DEFAULT_SOLANA_TOKENS.map((seed) => {
    const enriched = multiByAddress.get(seed.address);
    if (enriched) {
      return {
        ...enriched,
        name: enriched.name || seed.name,
        symbol: enriched.symbol || seed.symbol,
        isDefault: true,
      };
    }
    return {
      address: seed.address,
      name: seed.name,
      symbol: seed.symbol,
      imageUrl: null,
      priceUsd: null,
      priceChange24hPct: null,
      volume24hUsd: null,
      reserveInUsd: null,
      poolAddress: null,
      dexName: null,
      poolAgeDays: null,
      isDefault: true,
    };
  });

  // Extract 6–8 unique trending Solana tokens
  const trending: DiscoverToken[] = [];
  if (trendingRes.status === "fulfilled" && trendingRes.value?.data) {
    const includedMap = new Map<string, CgIncludedResource>();
    for (const inc of trendingRes.value.included ?? []) {
      includedMap.set(`${inc.type}:${inc.id}`, inc);
    }

    const seenTrendingAddresses = new Set<string>();
    for (const pool of trendingRes.value.data) {
      if (trending.length >= 8) break;
      const baseId = pool.relationships?.base_token?.data?.id;
      if (!baseId) continue;

      const baseToken = includedMap.get(`token:${baseId}`);
      const tokenAddress = baseToken?.attributes?.address;
      if (!tokenAddress) continue;
      if (
        defaultAddressSet.has(tokenAddress) ||
        seenTrendingAddresses.has(tokenAddress)
      ) {
        continue;
      }

      const dexId = pool.relationships?.dex?.data?.id;
      const dex = dexId ? includedMap.get(`dex:${dexId}`) : undefined;
      const attr = pool.attributes ?? {};

      seenTrendingAddresses.add(tokenAddress);
      trending.push({
        address: tokenAddress,
        name: baseToken?.attributes?.name ?? attr.name ?? "Unknown Token",
        symbol: baseToken?.attributes?.symbol ?? "TOKEN",
        imageUrl: baseToken?.attributes?.image_url ?? null,
        priceUsd: toFiniteNumber(attr.base_token_price_usd),
        priceChange24hPct: toFiniteNumber(attr.price_change_percentage?.h24),
        volume24hUsd: toFiniteNumber(attr.volume_usd?.h24),
        reserveInUsd: toFiniteNumber(attr.reserve_in_usd),
        poolAddress: attr.address ?? null,
        dexName: dex?.attributes?.name ?? dexId ?? null,
        poolAgeDays: calcAgeDays(attr.pool_created_at),
      });
    }
  } else if (trendingRes.status === "rejected") {
    warnings.push(
      trendingRes.reason instanceof Error
        ? `Could not load trending Solana pools: ${trendingRes.reason.message}`
        : "Could not load trending Solana pools."
    );
  }

  const payload: DiscoverResponse = {
    defaults,
    trending,
    warnings,
    updatedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload, { status: 200 });
}
