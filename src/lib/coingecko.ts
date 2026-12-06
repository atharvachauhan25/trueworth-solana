const COINGECKO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_CACHE_ENTRIES = 250;

export class CoinGeckoError extends Error {
  public readonly status: number;
  public readonly code:
    | "CONFIG_ERROR"
    | "RATE_LIMITED"
    | "TIMEOUT"
    | "NOT_FOUND"
    | "UPSTREAM_ERROR";

  constructor(
    message: string,
    status: number,
    code: CoinGeckoError["code"]
  ) {
    super(message);
    this.name = "CoinGeckoError";
    this.status = status;
    this.code = code;
  }
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const responseCache = new Map<string, CacheEntry<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

function assertServerSide(): void {
  if (typeof window !== "undefined") {
    throw new Error("CoinGecko client must only be used on the server.");
  }
}

function getApiKey(): string {
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key || key === "your_coingecko_analyst_key_here") {
    throw new CoinGeckoError(
      "Server configuration error: COINGECKO_API_KEY is missing.",
      500,
      "CONFIG_ERROR"
    );
  }
  return key;
}

function setCache<T>(key: string, value: T, ttlMs: number): void {
  if (ttlMs <= 0) return;
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) {
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

async function fetchWithTimeout(
  url: string,
  apiKey: string,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-cg-pro-api-key": apiKey,
      },
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new CoinGeckoError(
        "CoinGecko request timed out.",
        504,
        "TIMEOUT"
      );
    }
    throw new CoinGeckoError(
      "Failed to reach CoinGecko API.",
      502,
      "UPSTREAM_ERROR"
    );
  } finally {
    clearTimeout(timer);
  }
}

export interface FetchCoinGeckoOptions {
  ttlMs?: number;
  timeoutMs?: number;
  allowNotFound?: boolean;
}

export async function fetchCoinGecko<T>(
  pathWithQuery: string,
  options: FetchCoinGeckoOptions = {}
): Promise<T | null> {
  assertServerSide();

  const {
    ttlMs = 20_000,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    allowNotFound = false,
  } = options;

  const normalizedPath = pathWithQuery.startsWith("/")
    ? pathWithQuery
    : `/${pathWithQuery}`;
  const url = `${COINGECKO_BASE_URL}${normalizedPath}`;

  const cached = responseCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as T;
  }

  const inflight = inflightRequests.get(url);
  if (inflight) {
    return (await inflight) as T | null;
  }

  const apiKey = getApiKey();

  const requestPromise = (async (): Promise<T | null> => {
    let response = await fetchWithTimeout(url, apiKey, timeoutMs);

    // Handle short rate-limit backoff once if Retry-After <= 2s
    if (response.status === 429) {
      const retryAfterRaw = response.headers.get("retry-after");
      const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : 1;
      if (Number.isFinite(retryAfterSec) && retryAfterSec > 0 && retryAfterSec <= 2) {
        await new Promise((resolve) => setTimeout(resolve, retryAfterSec * 1000));
        response = await fetchWithTimeout(url, apiKey, timeoutMs);
      }
    }

    if (response.status === 404 && allowNotFound) {
      return null;
    }

    if (response.status === 404) {
      throw new CoinGeckoError(
        "Token or resource not found on CoinGecko.",
        404,
        "NOT_FOUND"
      );
    }

    if (response.status === 429) {
      throw new CoinGeckoError(
        "CoinGecko API rate limit exceeded. Please try again shortly.",
        429,
        "RATE_LIMITED"
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new CoinGeckoError(
        "CoinGecko API key was rejected or lacks plan access for this endpoint.",
        502,
        "UPSTREAM_ERROR"
      );
    }

    if (!response.ok) {
      throw new CoinGeckoError(
        `CoinGecko API returned HTTP ${response.status}.`,
        502,
        "UPSTREAM_ERROR"
      );
    }

    const json = (await response.json()) as T;
    setCache(url, json, ttlMs);
    return json;
  })();

  inflightRequests.set(url, requestPromise);
  try {
    return await requestPromise;
  } finally {
    inflightRequests.delete(url);
  }
}

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
