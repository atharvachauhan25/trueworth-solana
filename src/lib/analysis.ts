import { WRAPPED_SOL_MINT } from "./solana";
import type {
  DerivedAnalysis,
  OnChainMintAnalysis,
  PoolSummary,
  Verdict,
} from "./types";

const VERDICT_RANK: Record<Verdict, number> = {
  SAFE: 0,
  CAUTION: 1,
  HIGH_RISK: 2,
};

function escalateVerdict(current: Verdict, candidate: Verdict): Verdict {
  return VERDICT_RANK[candidate] > VERDICT_RANK[current] ? candidate : current;
}

function formatUsdCompact(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

export function estimateConstantProductSlippage(
  tradeUsd: number,
  poolReserveInUsd: number | null
): {
  slippagePct: number;
  realizableUsd: number;
  poolSideReserveUsd: number | null;
} {
  if (tradeUsd <= 0) {
    return {
      slippagePct: 0,
      realizableUsd: 0,
      poolSideReserveUsd:
        poolReserveInUsd !== null && poolReserveInUsd > 0
          ? poolReserveInUsd / 2
          : null,
    };
  }

  if (poolReserveInUsd === null || poolReserveInUsd <= 0) {
    return {
      slippagePct: 100,
      realizableUsd: 0,
      poolSideReserveUsd: 0,
    };
  }

  // Constant-product AMM estimate: half of total reserve_in_usd sits on the exit side
  const poolSideReserveUsd = poolReserveInUsd / 2;
  const rawSlippageRatio = tradeUsd / (poolSideReserveUsd + tradeUsd);
  const clampedRatio = Math.min(Math.max(rawSlippageRatio, 0), 1);
  const slippagePct = Number((clampedRatio * 100).toFixed(2));
  const realizableUsd = Number((tradeUsd * (1 - clampedRatio)).toFixed(2));

  return {
    slippagePct,
    realizableUsd,
    poolSideReserveUsd: Number(poolSideReserveUsd.toFixed(2)),
  };
}

export interface ComputeDerivedAnalysisInput {
  mintAddress: string;
  requestedAmount: number | null;
  spotPriceUsd: number | null;
  topPool: PoolSummary | null;
  onChain: OnChainMintAnalysis | null;
  coingeckoMeta: {
    gtVerified: boolean;
    holdersCount: number | null;
    isHoneypot: string | boolean | null;
    coingeckoTop10Pct: number | null;
    coingeckoMintAuthority: string | null;
    coingeckoFreezeAuthority: string | null;
  };
  anomalousTradesCount: number;
}

export function computeDerivedAnalysis(
  input: ComputeDerivedAnalysisInput
): DerivedAnalysis {
  const {
    mintAddress,
    requestedAmount,
    spotPriceUsd,
    topPool,
    onChain,
    coingeckoMeta,
    anomalousTradesCount,
  } = input;

  const isWrappedSol = mintAddress === WRAPPED_SOL_MINT;
  const topPoolReserveUsd = topPool ? topPool.reserveInUsd : null;

  // Determine token amount to simulate: use caller's amount, or default to ~$100 position
  let simulatedTokenAmount = 1;
  let isDefaultReferenceAmount = false;
  if (requestedAmount !== null && requestedAmount > 0) {
    simulatedTokenAmount = requestedAmount;
  } else {
    isDefaultReferenceAmount = true;
    simulatedTokenAmount =
      spotPriceUsd !== null && spotPriceUsd > 0
        ? Number((100 / spotPriceUsd).toPrecision(6))
        : 100;
  }

  let paperValueUsd: number | null = null;
  let estimatedRealizableUsd: number | null = null;
  let estimatedSlippagePct: number | null = null;
  let cashOutGapUsd: number | null = null;
  let poolSideReserveUsd: number | null =
    topPoolReserveUsd !== null && topPoolReserveUsd > 0
      ? Number((topPoolReserveUsd / 2).toFixed(2))
      : topPoolReserveUsd === 0
      ? 0
      : null;

  if (spotPriceUsd !== null && spotPriceUsd > 0) {
    paperValueUsd = Number((simulatedTokenAmount * spotPriceUsd).toFixed(2));
    const ammEstimate = estimateConstantProductSlippage(
      paperValueUsd,
      topPoolReserveUsd
    );
    estimatedSlippagePct = ammEstimate.slippagePct;
    estimatedRealizableUsd = ammEstimate.realizableUsd;
    poolSideReserveUsd = ammEstimate.poolSideReserveUsd;
    cashOutGapUsd = Number((paperValueUsd - estimatedRealizableUsd).toFixed(2));
  }

  const depthTiers = [100, 1000, 10000].map((targetUsd) => {
    if (topPoolReserveUsd === null) {
      return {
        targetUsd,
        estimatedSlippagePct: null,
        estimatedRealizableUsd: null,
      };
    }
    const est = estimateConstantProductSlippage(targetUsd, topPoolReserveUsd);
    return {
      targetUsd,
      estimatedSlippagePct: est.slippagePct,
      estimatedRealizableUsd: est.realizableUsd,
    };
  });

  let verdict: Verdict = "SAFE";
  const reasons: string[] = [];

  // 1. Liquidity checks
  if (!topPool || topPoolReserveUsd === null || topPoolReserveUsd <= 0) {
    verdict = escalateVerdict(verdict, "HIGH_RISK");
    reasons.push(
      "No active liquidity pool was found — you likely cannot sell this token for cash right now."
    );
  } else if (topPoolReserveUsd < 10_000) {
    verdict = escalateVerdict(verdict, "HIGH_RISK");
    reasons.push(
      `Very thin pool liquidity (${formatUsdCompact(topPoolReserveUsd)}) — even small sell orders suffer heavy price impact.`
    );
  } else if (topPoolReserveUsd < 100_000) {
    verdict = escalateVerdict(verdict, "CAUTION");
    reasons.push(
      `Moderate-to-thin pool liquidity (${formatUsdCompact(topPoolReserveUsd)}) — larger cash-outs may face noticeable slippage.`
    );
  }

  // 2. Slippage on simulated amount
  if (estimatedSlippagePct !== null) {
    if (estimatedSlippagePct >= 15) {
      verdict = escalateVerdict(verdict, "HIGH_RISK");
      reasons.push(
        `Estimated cash-out slippage is very high (${estimatedSlippagePct.toFixed(1)}%) on this position size.`
      );
    } else if (estimatedSlippagePct >= 3) {
      verdict = escalateVerdict(verdict, "CAUTION");
      reasons.push(
        `Selling this amount is estimated to lose ~${estimatedSlippagePct.toFixed(1)}% to pool price impact.`
      );
    }
  } else if (spotPriceUsd === null) {
    verdict = escalateVerdict(verdict, "HIGH_RISK");
    reasons.push(
      "No reliable USD market price is available — paper value cannot be verified."
    );
  }

  // 3. Mint & Freeze Authority checks (prefer live on-chain RPC over CoinGecko metadata)
  const hasMintAuthority = onChain
    ? onChain.mintAuthority !== null
    : coingeckoMeta.coingeckoMintAuthority === "yes";
  const hasFreezeAuthority = onChain
    ? onChain.freezeAuthority !== null
    : coingeckoMeta.coingeckoFreezeAuthority === "yes";

  const isEstablishedVerified =
    coingeckoMeta.gtVerified &&
    topPoolReserveUsd !== null &&
    topPoolReserveUsd >= 5_000_000;

  if (hasFreezeAuthority && !isWrappedSol) {
    if (isEstablishedVerified) {
      verdict = escalateVerdict(verdict, "CAUTION");
      reasons.push(
        "Freeze authority is active — the issuer can freeze token accounts (common for regulated stablecoins, though still centralized)."
      );
    } else {
      verdict = escalateVerdict(verdict, "HIGH_RISK");
      reasons.push(
        "Freeze authority is active — the creator can freeze your wallet and prevent you from selling."
      );
    }
  }

  if (hasMintAuthority && !isWrappedSol) {
    if (isEstablishedVerified) {
      verdict = escalateVerdict(verdict, "CAUTION");
      reasons.push(
        "Mint authority is active — the issuer can mint additional supply."
      );
    } else {
      verdict = escalateVerdict(verdict, "HIGH_RISK");
      reasons.push(
        "Mint authority is active — the creator can print new tokens at any time, diluting holders."
      );
    }
  }

  // 4. Token-2022 extension checks
  if (onChain?.extensions) {
    const ext = onChain.extensions;
    if (ext.hasPermanentDelegate) {
      verdict = escalateVerdict(verdict, "HIGH_RISK");
      reasons.push(
        "Token-2022 Permanent Delegate is enabled — an admin key can move or burn tokens from any wallet without approval."
      );
    }
    if (ext.hasTransferFee && ext.transferFeeBps !== null && ext.transferFeeBps > 0) {
      const pct = (ext.transferFeeBps / 100).toFixed(2);
      if (ext.transferFeeBps >= 1000) {
        verdict = escalateVerdict(verdict, "HIGH_RISK");
      } else {
        verdict = escalateVerdict(verdict, "CAUTION");
      }
      reasons.push(
        `Built-in Token-2022 transfer fee (${pct}%) is deducted automatically on every transfer or swap.`
      );
    }
    if (ext.hasTransferHook) {
      verdict = escalateVerdict(verdict, "CAUTION");
      reasons.push(
        "Custom Token-2022 transfer hook runs external code on every transfer, which can restrict transfers."
      );
    }
    if (ext.hasMintCloseAuthority) {
      verdict = escalateVerdict(verdict, "CAUTION");
      reasons.push(
        "Mint close authority is enabled — if supply reaches zero, the mint can be closed and reinitialized."
      );
    }
    if (ext.hasPausable) {
      verdict = escalateVerdict(verdict, "CAUTION");
      reasons.push(
        "Pausable extension is enabled — the issuer can pause all token transfers."
      );
    }
  }

  // 5. Holder concentration checks (skip for Wrapped SOL where supply != native SOL)
  const isBlueChipRenounced =
    coingeckoMeta.gtVerified &&
    (coingeckoMeta.holdersCount ?? 0) >= 50_000 &&
    topPoolReserveUsd !== null &&
    topPoolReserveUsd >= 500_000 &&
    !hasMintAuthority &&
    !hasFreezeAuthority;

  if (!isWrappedSol) {
    const top10Pct =
      onChain?.top10ConcentrationPct ?? coingeckoMeta.coingeckoTop10Pct;
    if (top10Pct !== null) {
      if (isBlueChipRenounced && top10Pct > 50) {
        // Informational note only for established, verified, renounced tokens (e.g., JUP)
        reasons.push(
          `Top 10 accounts hold ${top10Pct.toFixed(1)}% of supply — typical for widely held tokens due to exchange custody, staking contracts, and DEX liquidity pools.`
        );
      } else if (top10Pct >= 80) {
        verdict = escalateVerdict(verdict, "HIGH_RISK");
        reasons.push(
          `Top 10 accounts hold ${top10Pct.toFixed(1)}% of total supply — extreme holder concentration.`
        );
      } else if (top10Pct >= 50) {
        verdict = escalateVerdict(verdict, "CAUTION");
        reasons.push(
          `Top 10 accounts hold ${top10Pct.toFixed(1)}% of supply (note: this may include exchange or DEX pool vaults).`
        );
      }
    }
  }

  // 6. Pool age checks
  if (topPool && topPool.ageDays !== null) {
    if (topPool.ageDays < 1) {
      verdict = escalateVerdict(verdict, "HIGH_RISK");
      reasons.push(
        "Main liquidity pool is less than 24 hours old — very new pools carry high rug-pull and volatility risk."
      );
    } else if (topPool.ageDays < 7) {
      verdict = escalateVerdict(verdict, "CAUTION");
      reasons.push(
        `Main liquidity pool is only ${Math.max(1, Math.floor(topPool.ageDays))} day(s) old — limited trading history.`
      );
    }
  }

  // 7. Honeypot, community reports & anomalous trades
  if (
    coingeckoMeta.isHoneypot === "yes" ||
    coingeckoMeta.isHoneypot === true
  ) {
    verdict = escalateVerdict(verdict, "HIGH_RISK");
    reasons.push(
      "Flagged as a potential honeypot — buyers may be blocked from selling."
    );
  }

  if (topPool?.communitySusReports && topPool.communitySusReports >= 5) {
    verdict = escalateVerdict(verdict, "HIGH_RISK");
    reasons.push(
      `${topPool.communitySusReports} suspicious activity reports were submitted by the community.`
    );
  } else if (topPool?.communitySusReports && topPool.communitySusReports >= 1) {
    verdict = escalateVerdict(verdict, "CAUTION");
    reasons.push(
      `${topPool.communitySusReports} suspicious activity report(s) flagged on GeckoTerminal.`
    );
  }

  if (anomalousTradesCount >= 3) {
    verdict = escalateVerdict(verdict, "CAUTION");
    reasons.push(
      `${anomalousTradesCount} of the most recent trades were flagged as anomalous.`
    );
  }

  // Add plain-English positive context when SAFE (or helpful baseline checks)
  if (verdict === "SAFE") {
    if (topPoolReserveUsd !== null) {
      reasons.push(
        `Deep pool liquidity (${formatUsdCompact(topPoolReserveUsd)}) supports typical cash-outs with low slippage.`
      );
    }
    if (!hasMintAuthority && !hasFreezeAuthority) {
      reasons.push(
        "On-chain mint and freeze authorities are permanently disabled."
      );
    }
    if (topPool?.ageDays !== null && topPool?.ageDays !== undefined && topPool.ageDays >= 30) {
      reasons.push(
        `Established pool history (${Math.floor(topPool.ageDays)} days old).`
      );
    }
  }

  return {
    methodology:
      "TrueWorth constant-product AMM cash-out estimate & on-chain risk heuristic (computed independently of CoinGecko)",
    isTrueWorthCalculation: true,
    simulatedTokenAmount,
    isDefaultReferenceAmount,
    spotPriceUsd,
    paperValueUsd,
    estimatedRealizableUsd,
    estimatedSlippagePct,
    cashOutGapUsd,
    topPoolReserveUsd,
    poolSideReserveUsd,
    verdict,
    reasons,
    depthTiers,
  };
}
