import { CoinGeckoPoolsClient, POPULAR_TRADING_MINTS } from "../src/coingeckoPools.mjs";
import { backtestLpOnOhlcv, computeExecutionSlippageCurve, buildStressScenarios } from "../src/lpMath.mjs";
import { SolanaVerifier } from "../src/solanaVerifier.mjs";

async function main() {
  const cg = new CoinGeckoPoolsClient();
  const solana = new SolanaVerifier();
  const jupMint = POPULAR_TRADING_MINTS[0].mint;

  console.log("[1/4] Fetching trending Solana pools via CoinGecko Onchain API...");
  const trending = await cg.getTrendingPools(5);
  console.log(`  -> Loaded ${trending.pools.length} trending pools. Lead: ${trending.pools[0]?.name} ($${Math.round(trending.pools[0]?.reserveUsd || 0).toLocaleString()} reserve)`);

  console.log("[2/4] Fetching JUP cross-DEX pools + 30d OHLCV candles...");
  const jupPools = await cg.getTokenPools(jupMint, 6);
  const topPool = jupPools.pools[0];
  if (!topPool) throw new Error("Expected at least 1 active JUP pool");
  const ohlcv = await cg.getPoolOhlcv(topPool.poolAddress, 30);
  console.log(`  -> Top JUP pool: ${topPool.dexId} (${topPool.poolAddress}) | Liquidity $${Math.round(topPool.reserveUsd).toLocaleString()} | 24h Vol $${Math.round(topPool.volume24hUsd).toLocaleString()}`);
  console.log(`  -> Loaded ${ohlcv.candles.length} daily OHLCV candles (${ohlcv.candles[0]?.dateIso} -> ${ohlcv.candles[ohlcv.candles.length - 1]?.dateIso})`);

  console.log("[3/4] Running CLMM LP Backtest + Stress Scenarios + Execution Curve...");
  const backtest = backtestLpOnOhlcv({
    candles: ohlcv.candles,
    depositUsd: 1000,
    lowerPct: -0.2,
    upperPct: 0.25,
    feeTierBps: topPool.feeTierBps,
    poolReserveUsd: topPool.reserveUsd
  });
  const slippage = computeExecutionSlippageCurve({ reserveUsd: topPool.reserveUsd, feeTierBps: topPool.feeTierBps });
  const stress = buildStressScenarios({
    entryPrice: backtest.entryPrice,
    lowerPrice: backtest.lowerPrice,
    upperPrice: backtest.upperPrice,
    depositUsd: 1000,
    estimatedFeesUsd: backtest.totalFeesUsd
  });
  console.log(`  -> Time-in-range: ${backtest.timeInRangePct}% (${backtest.inRangeDays}/${backtest.daysEvaluated}d) | Est. Fees: $${backtest.totalFeesUsd} (${backtest.feeAprPct}% APR) | Net CLMM+Fees: $${backtest.clmmFinalValueUsd}`);
  console.log(`  -> $10k swap impact: ${slippage.find((s) => s.tradeSizeUsd === 10000)?.priceImpactPct}% | -30% stress IL: ${stress.find((s) => s.shockPct === -30)?.ilPctOfHodl}%`);

  console.log("[4/4] Verifying JUP mint authorities on Solana Mainnet-Beta...");
  const sol = await solana.verifyTokenMint(jupMint);
  console.log(`  -> Solana RPC reachable=${sol.rpcReachable} | Verdict=${sol.safetyVerdict} | Decimals=${sol.decimals} | Slot=${sol.slot}`);
  console.log("LIVE PROBE PASSED");
}

main().catch((err) => {
  console.error("LIVE PROBE FAILED:", err);
  process.exit(1);
});
