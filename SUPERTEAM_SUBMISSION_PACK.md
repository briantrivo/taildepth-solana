# Superteam Earn Submission Pack — TailDepth Pro (Trading & Financial Markets Track)

- **Bounty Listing:** `https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data` (Trading & Financial Markets Track)
- **Project Name:** TailDepth Pro — Solana Long-Tail CLMM Backtester & Execution Depth Terminal
- **One-Line Tagline:** Backtest concentrated LP strategies on real CoinGecko 30-day pool OHLCV candles, compare cross-DEX slippage curves, and audit Solana mint authorities in real time.
- **GitHub Repository:** `https://github.com/briantrivo/taildepth-solana`
- **Live Deployed App:** `https://briantrivo.github.io/taildepth-solana/`
- **Local Demo Video:** `d:\AGENT OHANA\solana-bounty-team\hackathon-taildepth-trading-2026\demo\taildepth_demo_1080p.mp4` (~75s, 1080p H.264 + AAC)

## Submission Answers (Copy-Paste Ready)

- **How Coingecko API is used:**
  TailDepth Pro uses CoinGecko Onchain API (`/networks/solana/tokens/{mint}/pools`, `/networks/solana/trending_pools`, and `/networks/solana/pools/{pool}/ohlcv/day`) plus CoinGecko API v3 (`/simple/price`) to power real 30-day historical CLMM LP backtests, cross-DEX fee/reserve leaderboards, and order slippage modeling with explicit CoinGecko API attribution throughout the UI and documentation.

- **How Solana is used:**
  Queries Solana Mainnet-Beta JSON-RPC (`getAccountInfo` `jsonParsed`, `getTokenSupply`, `getSlot`) in real time to verify SPL token `mintAuthority`, `freezeAuthority`, decimals, and supply immutability, paired with exact Raydium/Orca CLMM virtual liquidity equations and constant-product price impact modeling.
