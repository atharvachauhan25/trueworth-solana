# TrueWorth — Real Solana Cash-Out Value & Plain-English Safety Checker

**TrueWorth** is a beginner-friendly Solana consumer app that shows the difference between a token's **"paper value"** (spot price × balance) and its **real estimated cash-out value** after DEX pool depth and price impact—paired with plain-English safety checks verified live on-chain.

## The Problem Solved

Wallets and portfolio trackers display token balances at the last traded spot price. For low-liquidity or newly launched Solana tokens, that "paper value" is misleading: trying to sell even $100 or $1,000 can lose 20%–90%+ to AMM slippage, or fail altogether if the creator kept freeze authority or Token-2022 permanent delegate controls.

TrueWorth translates complex on-chain and DEX pool data into three clear, jargon-free answers:
1. **Paper Value vs. Real Cash-Out Value** (with `$100`, `$1,000`, and `$10,000` exit impact bars)
2. **Plain-English Safety Verdict** (`SAFE`, `CAUTION`, or `HIGH RISK`) answering whether creators can mint more tokens, freeze wallets, or control most of the supply
3. **7-Day Price Trend & Market Pulse** with a 1-click **Copy Shareable Summary** button

---

## Setup & Local Development

### Prerequisites
- Node.js 20+
- A CoinGecko Analyst/Pro API key (`COINGECKO_API_KEY`)
- A Solana mainnet RPC URL (`SOLANA_RPC_URL`, defaults to `https://api.mainnet-beta.solana.com`)

### Installation

1. Install dependencies (on Windows PowerShell/CMD, use `npm.cmd`):
   ```bash
   npm.cmd install
   ```

2. Create your `.env` file from `.env.example` and add your keys:
   ```bash
   cp .env.example .env
   ```
   Then set in `.env`:
   ```env
   COINGECKO_API_KEY=your_coingecko_analyst_key_here
   SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
   ```
   > **Security note:** `COINGECKO_API_KEY` and `SOLANA_RPC_URL` are read strictly inside server-side Next.js API routes (`src/app/api/*`) and are never exposed to browser clients or `NEXT_PUBLIC_*` environment variables.

3. Start the development server:
   ```bash
   npm.cmd run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## How CoinGecko API is Used

All CoinGecko requests are made server-side through [`src/lib/coingecko.ts`](src/lib/coingecko.ts) against `https://pro-api.coingecko.com/api/v3` using the `x-cg-pro-api-key` header, with timeout guards, short TTL caching, and rate-limit handling:

- `GET /onchain/networks/solana/tokens/{address}/info` — Token metadata, verification status, holder distribution, and authority/honeypot signals
- `GET /onchain/networks/solana/tokens/{address}/pools?include=base_token,quote_token,dex` — Top liquidity pools, `reserve_in_usd`, pool creation timestamp, 24h volume, and 24h buy/sell counts
- `GET /onchain/networks/solana/tokens/{address}/ohlcv/hour?aggregate=4&limit=42` — 7-day 4-hour OHLCV candles for the 7-day sparkline
- `GET /onchain/networks/solana/tokens/{address}/trades?per_page=30` — Recent DEX swaps and anomalous trade flags
- `GET /onchain/wallets/{address}/balances?networks=solana` — Indexed Solana wallet holdings for connected wallet scans
- `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` — Batch token price and top-pool liquidity enrichment for wallet holdings and default tokens
- `GET /onchain/networks/solana/trending_pools?include=base_token,quote_token,dex` — Live trending Solana pools for 1-click try-it chips

> **Disclaimer:** Cash-out slippage estimates and `SAFE` / `CAUTION` / `HIGH RISK` safety verdicts (`derivedAnalysis`) are TrueWorth's own independent calculations—not CoinGecko scores and not financial advice.  
> Powered by [CoinGecko API](https://www.coingecko.com/en/api/) · On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com/).

---

## How Solana is Used

- **Wallet Connection (`@solana/wallet-adapter-react`)**: [`src/components/SolanaProvider.tsx`](src/components/SolanaProvider.tsx) configures **Phantom** and **Solflare** adapters with `WalletModalProvider` so users can connect a wallet and inspect every holding's paper vs. estimated cash-out value in one click.
- **Live On-Chain Mint & Wallet Inspection (`@solana/web3.js`)**: [`src/lib/solana.ts`](src/lib/solana.ts) validates base58 addresses with `PublicKey` and queries live Solana RPC state:
  - `getParsedAccountInfo` on token mints to detect SPL Token vs. **Token-2022** ownership, verify live `mintAuthority` and `freezeAuthority`, and inspect Token-2022 extensions (`permanentDelegate`, `transferFeeConfig`, `transferHook`, `mintCloseAuthority`, `pausable`)
  - `getTokenSupply` and `getTokenLargestAccounts` to cross-check live circulating supply and top-10 account concentration
  - `getBalance` and `getParsedTokenAccountsByOwner` (across both SPL Token and Token-2022 programs) for live wallet balances

---

## Screenshots

### 1. Command-Bar Search, Quick Try Chips & Blue-Chip Reality Check (`SOL` — `99/100 SAFE`)
![TrueWorth Hero and SOL SAFE View](docs/screenshots/01-hero-sol-safe.png)

### 2. Interactive 7-Day Price Chart & Plain-English Safety Feed (`JUP`)
![TrueWorth Interactive Chart and Safety Feed](docs/screenshots/02-jup-chart-safety.png)

### 3. Long-Tail Token Risk Detection (`Blep` — `44/100 HIGH RISK`)
![TrueWorth Long-Tail Token Risk View](docs/screenshots/03-longtail-risk-exit.png)

### 4. Exit Simulator (`$100` / `$1K` / `$10K`) & CoinGecko / GeckoTerminal Attribution
![TrueWorth Exit Simulator and Attribution](docs/screenshots/04-exit-simulator-attribution.png)
