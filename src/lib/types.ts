export type Verdict = "SAFE" | "CAUTION" | "HIGH_RISK";

export type TokenProgramVariant = "spl-token" | "token-2022" | "native";

export interface Token2022ExtensionSummary {
  hasPermanentDelegate: boolean;
  permanentDelegateAddress: string | null;
  hasTransferFee: boolean;
  transferFeeBps: number | null;
  hasTransferHook: boolean;
  transferHookProgram: string | null;
  hasMintCloseAuthority: boolean;
  mintCloseAuthority: string | null;
  hasPausable: boolean;
  defaultAccountState: string | null;
  rawExtensions: string[];
}

export interface OnChainMintAnalysis {
  mintAddress: string;
  tokenProgram: TokenProgramVariant;
  isInitialized: boolean;
  decimals: number;
  supplyRaw: string;
  supplyUi: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  topHolders: Array<{
    address: string;
    amountRaw: string;
    uiAmount: number;
    pctOfSupply: number;
  }>;
  top10ConcentrationPct: number | null;
  extensions: Token2022ExtensionSummary | null;
}

export interface PoolSummary {
  address: string;
  name: string;
  dexName: string | null;
  dexId: string | null;
  createdAt: string | null;
  ageDays: number | null;
  tokenPriceUsd: number | null;
  reserveInUsd: number;
  volume24hUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  priceChange24hPct: number | null;
  buys24h: number | null;
  sells24h: number | null;
  sentimentPositivePct: number | null;
  communitySusReports: number | null;
  baseTokenAddress: string | null;
  baseTokenSymbol: string | null;
  quoteTokenAddress: string | null;
  quoteTokenSymbol: string | null;
}

export interface OhlcvCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TradeSample {
  txHash: string;
  kind: string;
  volumeUsd: number;
  priceUsd: number | null;
  timestamp: string;
  isAnomalous: boolean;
  poolAddress: string;
  poolDex: string;
}

export interface DerivedAnalysis {
  methodology: string;
  isTrueWorthCalculation: true;
  simulatedTokenAmount: number;
  isDefaultReferenceAmount: boolean;
  spotPriceUsd: number | null;
  paperValueUsd: number | null;
  estimatedRealizableUsd: number | null;
  estimatedSlippagePct: number | null;
  cashOutGapUsd: number | null;
  topPoolReserveUsd: number | null;
  poolSideReserveUsd: number | null;
  verdict: Verdict;
  reasons: string[];
  depthTiers: Array<{
    targetUsd: number;
    estimatedSlippagePct: number | null;
    estimatedRealizableUsd: number | null;
  }>;
}

export interface TokenCheckResponse {
  address: string;
  metadata: {
    name: string | null;
    symbol: string | null;
    decimals: number;
    imageUrl: string | null;
    coingeckoCoinId: string | null;
    gtScore: number | null;
    gtVerified: boolean;
    isHoneypot: string | boolean | null;
    isNsfw: boolean;
    websites: string[];
    holdersCount: number | null;
    coingeckoTop10Pct: number | null;
    coingeckoMintAuthority: string | null;
    coingeckoFreezeAuthority: string | null;
    developerHoldingPct: number | null;
    launchpadCompleted: boolean | null;
  };
  onChain: OnChainMintAnalysis | null;
  topPool: PoolSummary | null;
  pools: PoolSummary[];
  ohlcv: OhlcvCandle[];
  recentTrades: {
    count: number;
    anomalousCount: number;
    samples: TradeSample[];
  };
  derivedAnalysis: DerivedAnalysis;
  warnings: string[];
  checkedAt: string;
}

export type LiquidityWarningLevel =
  | "NONE"
  | "LOW_LIQUIDITY"
  | "NO_LIQUIDITY"
  | "UNVERIFIED_PRICE";

export interface WalletHolding {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  imageUrl: string | null;
  tokenProgram: TokenProgramVariant;
  balance: number;
  balanceRaw: string;
  priceUsd: number | null;
  paperValueUsd: number | null;
  estimatedRealizableUsd: number | null;
  estimatedSlippagePct: number | null;
  topPoolReserveUsd: number | null;
  totalReserveInUsd: number | null;
  h24PriceChangePct: number | null;
  liquidityWarning: {
    level: LiquidityWarningLevel;
    message: string;
  };
}

export interface WalletScanResponse {
  address: string;
  solBalance: number;
  totalPaperValueUsd: number;
  totalEstimatedRealizableUsd: number;
  valueAtRiskUsd: number;
  holdingsCount: number;
  flaggedCount: number;
  holdings: WalletHolding[];
  warnings: string[];
  scannedAt: string;
}

export interface DiscoverToken {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  volume24hUsd: number | null;
  reserveInUsd: number | null;
  poolAddress: string | null;
  dexName: string | null;
  poolAgeDays: number | null;
  isDefault?: boolean;
}

export interface DiscoverResponse {
  defaults: DiscoverToken[];
  trending: DiscoverToken[];
  warnings: string[];
  updatedAt: string;
}
