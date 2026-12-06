import {
  Connection,
  LAMPORTS_PER_SOL,
  ParsedAccountData,
  PublicKey,
} from "@solana/web3.js";
import type {
  OnChainMintAnalysis,
  Token2022ExtensionSummary,
  TokenProgramVariant,
} from "./types";

export const SPL_TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);
export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);
export const WRAPPED_SOL_MINT =
  "So11111111111111111111111111111111111111112";

const RPC_TIMEOUT_MS = 10_000;

function assertServerSide(): void {
  if (typeof window !== "undefined") {
    throw new Error("Solana RPC client must only be used on the server.");
  }
}

export function validateSolanaAddress(raw: string | null | undefined): PublicKey | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return null;
  try {
    const pubkey = new PublicKey(trimmed);
    if (pubkey.toBase58() !== trimmed) {
      return null;
    }
    return pubkey;
  } catch {
    return null;
  }
}

function getRpcUrl(): string {
  assertServerSide();
  const configured = process.env.SOLANA_RPC_URL?.trim();
  if (configured) {
    return configured;
  }
  return "https://api.mainnet-beta.solana.com";
}

function createRpcConnection(): Connection {
  const rpcUrl = getRpcUrl();
  const timedFetch: typeof fetch = async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
    try {
      return await fetch(input, {
        ...init,
        cache: "no-store",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  return new Connection(rpcUrl, {
    commitment: "confirmed",
    fetch: timedFetch,
    disableRetryOnRateLimit: true,
  });
}

function isParsedAccountData(data: unknown): data is ParsedAccountData {
  return (
    typeof data === "object" &&
    data !== null &&
    "parsed" in data &&
    "program" in data
  );
}

function parseToken2022Extensions(
  rawExtensions: unknown
): Token2022ExtensionSummary | null {
  if (!Array.isArray(rawExtensions) || rawExtensions.length === 0) {
    return null;
  }

  const summary: Token2022ExtensionSummary = {
    hasPermanentDelegate: false,
    permanentDelegateAddress: null,
    hasTransferFee: false,
    transferFeeBps: null,
    hasTransferHook: false,
    transferHookProgram: null,
    hasMintCloseAuthority: false,
    mintCloseAuthority: null,
    hasPausable: false,
    defaultAccountState: null,
    rawExtensions: [],
  };

  for (const ext of rawExtensions) {
    if (typeof ext !== "object" || ext === null) continue;
    const extObj = ext as { extension?: unknown; state?: Record<string, unknown> };
    const name = typeof extObj.extension === "string" ? extObj.extension : "";
    if (!name) continue;
    summary.rawExtensions.push(name);
    const state = extObj.state ?? {};

    if (name === "permanentDelegate") {
      const delegate =
        typeof state.delegate === "string" ? state.delegate : null;
      if (delegate) {
        summary.hasPermanentDelegate = true;
        summary.permanentDelegateAddress = delegate;
      }
    } else if (name === "transferFeeConfig") {
      summary.hasTransferFee = true;
      const newer = state.newerTransferFee as
        | { transferFeeBasisPoints?: number }
        | undefined;
      const older = state.olderTransferFee as
        | { transferFeeBasisPoints?: number }
        | undefined;
      const bps =
        typeof newer?.transferFeeBasisPoints === "number"
          ? newer.transferFeeBasisPoints
          : typeof older?.transferFeeBasisPoints === "number"
          ? older.transferFeeBasisPoints
          : null;
      summary.transferFeeBps = bps;
    } else if (name === "transferHook") {
      const programId =
        typeof state.programId === "string" ? state.programId : null;
      if (programId) {
        summary.hasTransferHook = true;
        summary.transferHookProgram = programId;
      }
    } else if (name === "mintCloseAuthority") {
      const closeAuth =
        typeof state.closeAuthority === "string" ? state.closeAuthority : null;
      if (closeAuth) {
        summary.hasMintCloseAuthority = true;
        summary.mintCloseAuthority = closeAuth;
      }
    } else if (name === "pausable") {
      summary.hasPausable = true;
    } else if (name === "defaultAccountState") {
      if (typeof state.accountState === "string") {
        summary.defaultAccountState = state.accountState;
      }
    }
  }

  return summary;
}

export interface OnChainMintResult {
  analysis: OnChainMintAnalysis | null;
  warnings: string[];
}

export async function analyzeMintOnChain(
  mintPubkey: PublicKey
): Promise<OnChainMintResult> {
  const connection = createRpcConnection();
  const warnings: string[] = [];
  const mintAddress = mintPubkey.toBase58();

  const [accountInfoRes, supplyRes, largestRes] = await Promise.allSettled([
    connection.getParsedAccountInfo(mintPubkey, "confirmed"),
    connection.getTokenSupply(mintPubkey, "confirmed"),
    connection.getTokenLargestAccounts(mintPubkey, "confirmed"),
  ]);

  if (accountInfoRes.status === "rejected") {
    warnings.push(
      "Could not fetch live mint account info from Solana RPC (timeout or rate limit)."
    );
    return { analysis: null, warnings };
  }

  const accountValue = accountInfoRes.value.value;
  if (!accountValue) {
    warnings.push("Mint account was not found on Solana mainnet.");
    return { analysis: null, warnings };
  }

  const ownerStr = accountValue.owner.toBase58();
  let tokenProgram: TokenProgramVariant;
  if (ownerStr === SPL_TOKEN_PROGRAM_ID.toBase58()) {
    tokenProgram = "spl-token";
  } else if (ownerStr === TOKEN_2022_PROGRAM_ID.toBase58()) {
    tokenProgram = "token-2022";
  } else {
    warnings.push(
      `Account is owned by ${ownerStr}, not an SPL Token or Token-2022 mint program.`
    );
    return { analysis: null, warnings };
  }

  if (!isParsedAccountData(accountValue.data)) {
    warnings.push("Solana RPC returned unparsed mint account data.");
    return { analysis: null, warnings };
  }

  const parsed = accountValue.data.parsed as {
    type?: string;
    info?: {
      mintAuthority?: string | null;
      freezeAuthority?: string | null;
      decimals?: number;
      supply?: string;
      isInitialized?: boolean;
      extensions?: unknown[];
    };
  };

  if (parsed.type !== "mint" || !parsed.info) {
    warnings.push("Provided Solana address is a token account or non-mint account, not a token mint.");
    return { analysis: null, warnings };
  }

  const info = parsed.info;
  let decimals = typeof info.decimals === "number" ? info.decimals : 0;
  let supplyRaw = typeof info.supply === "string" ? info.supply : "0";
  let supplyUi = Number(supplyRaw) / 10 ** decimals;

  if (supplyRes.status === "fulfilled" && supplyRes.value?.value) {
    const liveSupply = supplyRes.value.value;
    decimals = liveSupply.decimals;
    supplyRaw = liveSupply.amount;
    supplyUi =
      typeof liveSupply.uiAmount === "number"
        ? liveSupply.uiAmount
        : Number(liveSupply.amount) / 10 ** decimals;
  } else if (supplyRes.status === "rejected") {
    warnings.push("Live token supply query failed; using mint account supply field.");
  }

  const topHolders: OnChainMintAnalysis["topHolders"] = [];
  let top10ConcentrationPct: number | null = null;

  if (largestRes.status === "fulfilled" && Array.isArray(largestRes.value?.value)) {
    const totalSupplyNum = Number(supplyRaw);
    const items = largestRes.value.value.slice(0, 20);
    let top10RawSum = BigInt(0);

    items.forEach((holder, index) => {
      const holderRaw = holder.amount ?? "0";
      let pct = 0;
      if (totalSupplyNum > 0) {
        pct = (Number(holderRaw) / totalSupplyNum) * 100;
      }
      if (index < 10) {
        try {
          top10RawSum += BigInt(holderRaw);
        } catch {
          // ignore malformed bigint
        }
      }
      topHolders.push({
        address: holder.address.toBase58(),
        amountRaw: holderRaw,
        uiAmount:
          typeof holder.uiAmount === "number"
            ? holder.uiAmount
            : Number(holderRaw) / 10 ** decimals,
        pctOfSupply: Number(pct.toFixed(2)),
      });
    });

    if (totalSupplyNum > 0) {
      top10ConcentrationPct = Number(
        ((Number(top10RawSum) / totalSupplyNum) * 100).toFixed(2)
      );
    }
  } else if (largestRes.status === "rejected") {
    warnings.push(
      "Top-holder RPC lookup unavailable for this mint (common on high-holder tokens with public RPC)."
    );
  }

  const extensions =
    tokenProgram === "token-2022"
      ? parseToken2022Extensions(info.extensions)
      : null;

  return {
    analysis: {
      mintAddress,
      tokenProgram,
      isInitialized: Boolean(info.isInitialized),
      decimals,
      supplyRaw,
      supplyUi,
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      topHolders,
      top10ConcentrationPct,
      extensions,
    },
    warnings,
  };
}

export interface OnChainWalletTokenBalance {
  mint: string;
  decimals: number;
  amountRaw: string;
  uiAmount: number;
  tokenProgram: TokenProgramVariant;
}

export interface OnChainWalletResult {
  solBalance: number | null;
  tokens: OnChainWalletTokenBalance[];
  warnings: string[];
}

export async function scanWalletOnChain(
  walletPubkey: PublicKey
): Promise<OnChainWalletResult> {
  const connection = createRpcConnection();
  const warnings: string[] = [];

  const [solRes, splRes, token2022Res] = await Promise.allSettled([
    connection.getBalance(walletPubkey, "confirmed"),
    connection.getParsedTokenAccountsByOwner(
      walletPubkey,
      { programId: SPL_TOKEN_PROGRAM_ID },
      "confirmed"
    ),
    connection.getParsedTokenAccountsByOwner(
      walletPubkey,
      { programId: TOKEN_2022_PROGRAM_ID },
      "confirmed"
    ),
  ]);

  let solBalance: number | null = null;
  if (solRes.status === "fulfilled") {
    solBalance = solRes.value / LAMPORTS_PER_SOL;
  } else {
    warnings.push("Failed to fetch SOL balance from Solana RPC.");
  }

  const aggregated = new Map<
    string,
    {
      mint: string;
      decimals: number;
      rawSum: bigint;
      tokenProgram: TokenProgramVariant;
    }
  >();

  const collectProgramAccounts = (
    result: PromiseSettledResult<
      Awaited<ReturnType<Connection["getParsedTokenAccountsByOwner"]>>
    >,
    program: TokenProgramVariant,
    label: string
  ) => {
    if (result.status === "rejected") {
      warnings.push(`Failed to fetch ${label} accounts from Solana RPC.`);
      return;
    }

    for (const item of result.value.value) {
      if (!isParsedAccountData(item.account.data)) continue;
      const parsed = item.account.data.parsed as {
        info?: {
          mint?: string;
          tokenAmount?: {
            amount?: string;
            decimals?: number;
          };
        };
      };
      const mint = parsed.info?.mint;
      const rawStr = parsed.info?.tokenAmount?.amount;
      const decimals = parsed.info?.tokenAmount?.decimals;
      if (!mint || !rawStr || typeof decimals !== "number") continue;

      let rawBigInt: bigint;
      try {
        rawBigInt = BigInt(rawStr);
      } catch {
        continue;
      }
      if (rawBigInt <= BigInt(0)) continue;

      const existing = aggregated.get(mint);
      if (existing) {
        existing.rawSum += rawBigInt;
      } else {
        aggregated.set(mint, {
          mint,
          decimals,
          rawSum: rawBigInt,
          tokenProgram: program,
        });
      }
    }
  };

  collectProgramAccounts(splRes, "spl-token", "SPL Token");
  collectProgramAccounts(token2022Res, "token-2022", "Token-2022");

  const tokens: OnChainWalletTokenBalance[] = [];
  for (const entry of aggregated.values()) {
    const uiAmount = Number(entry.rawSum) / 10 ** entry.decimals;
    if (!Number.isFinite(uiAmount) || uiAmount <= 0) continue;
    tokens.push({
      mint: entry.mint,
      decimals: entry.decimals,
      amountRaw: entry.rawSum.toString(),
      uiAmount,
      tokenProgram: entry.tokenProgram,
    });
  }

  return {
    solBalance,
    tokens,
    warnings,
  };
}
