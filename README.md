# TailDepth Pro — Solana Long-Tail LP Backtester & Execution Depth Terminal

**TailDepth Pro** is an institutional-grade Solana Concentrated Liquidity (CLMM) backtester and multi-DEX execution analyzer for long-tail tokens, built for the **Superteam CoinGecko Long Tail Hackathon — Trading & Financial Markets Track**.

- **Live Web App (GitHub Pages):** https://briantrivo.github.io/taildepth-solana/
- **Zero External Runtime Dependencies:** Built cleanly on Node.js 20+ (`node:https`, `node:http`, `node:dns`), pure-JS SVG charting, and direct Solana JSON-RPC calls.

---

## Screenshots

![JUP 30d CLMM Backtest](screenshots/01_jup_clmm_backtest.png)
![BONK Price Shock Stress Curve](screenshots/02_bonk_stress_curve.png)
![BONK Cross-DEX Pool Leaderboard & Execution Slippage Curve](screenshots/03_wif_cross_dex_depth.png)
![$10K Tight Range & Solana Authority Guard](screenshots/04_tight_range_10k_size.png)

---

## How Coingecko API is used

TailDepth Pro relies directly on **CoinGecko API v3** and **CoinGecko Onchain API (GeckoTerminal v2)** for all historical candles, cross-DEX reserves, and trading volumes (always with visible CoinGecko API attribution in headers, chart subtitles, and footer):

1. **Cross-DEX Pool Discovery (`/api/v2/networks/solana/tokens/{mint}/pools`):** Discovers every active Solana DEX pool (Meteora, Orca, Raydium, PumpSwap) for any pasted token mint, extracting real-time reserve USD, 24h trading volume, `volume/liquidity` turnover ratio, and fee-tier basis points.
2. **Real 30-Day Daily OHLCV Replay (`/api/v2/networks/solana/pools/{pool}/ohlcv/day`):** Feeds actual chronological `[timestamp, open, high, low, close, volumeUsd]` candles directly into the CLMM backtest engine, turning off LP fee accrual automatically on days when candle `[low, high]` moves outside the trader's `[P_min, P_max]` tick band.
3. **Market Context (`/api/v3/simple/price`):** Fetches live USD prices and 24h changes for Solana ecosystem benchmarks (`SOL`, `JUP`, `BONK`, `WIF`, `RAY`), supporting optional `COINGECKO_DEMO_API_KEY` / `COINGECKO_PRO_API_KEY` environment headers with IPv4-first DNS ordering, 60-second caching, and HTTP 429 exponential backoff.

---

## How Solana is used

1. **Mainnet-Beta Mint & Freeze Authority Verification (`getAccountInfo` `jsonParsed`):** Audits any SPL token mint directly against Solana Mainnet-Beta RPC before deploying capital, flagging active `mintAuthority` (inflation risk) or `freezeAuthority` (account lock risk) alongside `IMMUTABLE_SAFE` badges.
2. **On-Chain Circulating Supply & Freshness Proof (`getTokenSupply`, `getSlot`):** Verifies live token decimals, UI supply, and latest confirmed Mainnet-Beta slot directly from chain state.
3. **Exact Solana CLMM Mathematical Engine (Raydium CLMM / Orca Whirlpool):** Implements analytical concentrated-liquidity inventory transitions ($x(P)$ below $P_a$, $y(P)$ above $P_b$, virtual liquidity $L$ in range) and capital efficiency multipliers vs full-range constant-product AMMs.

---

## Setup & Local Verification

```bash
git clone https://github.com/briantrivo/taildepth-solana.git
cd taildepth-solana
cp .env.example .env   # Optional: add COINGECKO_DEMO_API_KEY or SOLANA_RPC_URL
npm test               # Runs 14 deterministic unit & HTTP API integration tests
npm run probe          # Probes live CoinGecko 30d OHLCV & Solana Mainnet-Beta RPC
npm start              # Starts local terminal at http://127.0.0.1:8799
```
