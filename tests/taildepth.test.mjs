import test from "node:test";
import assert from "node:assert/strict";
import {
  computeV2ImpermanentLoss,
  computeClmmImpermanentLoss,
  backtestLpOnOhlcv,
  computeExecutionSlippageCurve,
  buildStressScenarios
} from "../src/lpMath.mjs";
import {
  CoinGeckoPoolsClient,
  inferFeeTierBps,
  normalizePoolItem,
  normalizeOhlcvCandles
} from "../src/coingeckoPools.mjs";
import { SolanaVerifier, isValidSolanaMint } from "../src/solanaVerifier.mjs";
import { startServer } from "../src/server.mjs";

const SAMPLE_CANDLES = [
  { timestampSec: 1700000000, dateIso: "2026-11-01", open: 1.0, high: 1.1, low: 0.92, close: 1.04, volumeUsd: 1_200_000 },
  { timestampSec: 1700086400, dateIso: "2026-11-02", open: 1.04, high: 1.18, low: 0.98, close: 1.12, volumeUsd: 1_500_000 },
  { timestampSec: 1700172800, dateIso: "2026-11-03", open: 1.12, high: 1.45, low: 1.1, close: 1.4, volumeUsd: 2_100_000 }, // high above +25% cap (partially in range)
  { timestampSec: 1700259200, dateIso: "2026-11-04", open: 1.4, high: 1.65, low: 1.35, close: 1.5, volumeUsd: 1_900_000 },  // completely out of range [0.80, 1.25]
  { timestampSec: 1700345600, dateIso: "2026-11-05", open: 1.5, high: 1.22, low: 1.02, close: 1.08, volumeUsd: 1_100_000 }  // back inside range
];

test("1. Exact V2 impermanent loss equals ~-5.72% at 2x price move", () => {
  const il = computeV2ImpermanentLoss(2);
  assert.ok(Math.abs(il - -0.057190958) < 1e-6);
  assert.equal(computeV2ImpermanentLoss(1), 0);
});

test("2. Exact CLMM impermanent loss computes 0 IL at entry and 100% quote asset above upper tick", () => {
  const atEntry = computeClmmImpermanentLoss({
    entryPrice: 1.0,
    currentPrice: 1.0,
    lowerPrice: 0.8,
    upperPrice: 1.25,
    depositUsd: 1000
  });
  assert.equal(atEntry.inRange, true);
  assert.ok(Math.abs(atEntry.ilUsd) < 0.05);
  assert.ok(atEntry.capitalEfficiencyMultiplier > 1);

  const aboveRange = computeClmmImpermanentLoss({
    entryPrice: 1.0,
    currentPrice: 1.5,
    lowerPrice: 0.8,
    upperPrice: 1.25,
    depositUsd: 1000
  });
  assert.equal(aboveRange.inRange, false);
  assert.equal(aboveRange.quoteSharePct, 100);
  assert.equal(aboveRange.baseSharePct, 0);
  assert.ok(aboveRange.ilUsd < 0);
});

test("3. CLMM converts to 100% base asset when price falls below lower bound", () => {
  const below = computeClmmImpermanentLoss({
    entryPrice: 1.0,
    currentPrice: 0.65,
    lowerPrice: 0.8,
    upperPrice: 1.25,
    depositUsd: 1000
  });
  assert.equal(below.inRange, false);
  assert.equal(below.baseSharePct, 100);
  assert.equal(below.quoteSharePct, 0);
});

test("4. Out-of-range days earn $0 fee while partial overlap earns proportional fee", () => {
  const res = backtestLpOnOhlcv({
    candles: SAMPLE_CANDLES,
    depositUsd: 1000,
    lowerPct: -0.2,
    upperPct: 0.25,
    feeTierBps: 25,
    poolReserveUsd: 1_000_000
  });
  assert.equal(res.daysEvaluated, 5);
  assert.equal(res.outOfRangeDays, 1);
  assert.equal(res.inRangeDays, 4);
  assert.equal(res.dailySeries[3].dayFeeUsd, 0);
  assert.ok(res.dailySeries[2].inRangeFraction > 0 && res.dailySeries[2].inRangeFraction < 1);
  assert.ok(res.totalFeesUsd > 0);
});

test("5. Execution slippage curve scales monotonically with trade size and classifies book depth", () => {
  const curve = computeExecutionSlippageCurve({ reserveUsd: 250_000, feeTierBps: 30 });
  assert.equal(curve.length, 6);
  for (let i = 1; i < curve.length; i++) {
    assert.ok(curve[i].priceImpactPct > curve[i - 1].priceImpactPct);
    assert.ok(curve[i].totalExecutionCostPct > curve[i - 1].totalExecutionCostPct);
  }
  assert.equal(curve[0].tier, "INSTITUTIONAL");
  assert.equal(curve[curve.length - 1].tier, "THIN_BOOK");
});

test("6. Stress scenario grid covers -50% through +100% shocks consistently", () => {
  const scenarios = buildStressScenarios({
    entryPrice: 1.0,
    lowerPrice: 0.8,
    upperPrice: 1.25,
    depositUsd: 1000,
    estimatedFeesUsd: 25
  });
  assert.equal(scenarios.length, 7);
  assert.equal(scenarios[0].shockPct, -50);
  assert.equal(scenarios[0].inRange, false);
  assert.equal(scenarios[3].shockPct, 0);
  assert.equal(scenarios[3].inRange, true);
  assert.equal(scenarios[3].clmmLpPlusFeesUsd, 1025);
});

test("7. Fee tier parser extracts pool percentages from DEX pool titles", () => {
  assert.equal(inferFeeTierBps("JUP / USDC 0.3%", "whirlpool"), 30);
  assert.equal(inferFeeTierBps("SOL / USDC 0.05%", "raydium-clmm"), 5);
  assert.equal(inferFeeTierBps("BONK / SOL", "meteora"), 20);
  assert.equal(inferFeeTierBps("MEME / SOL", "raydium"), 25);
});

test("8. Pool and OHLCV normalizers sort chronologically and sanitize reserves", () => {
  const normPool = normalizePoolItem({
    id: "solana_PoolABC",
    attributes: {
      address: "PoolABC",
      name: "JUP / USDC 0.25%",
      reserve_in_usd: "1450000",
      volume_usd: { h24: "725000" },
      base_token_price_usd: "0.21",
      price_change_percentage: { h24: "-1.8" },
      transactions: { h24: { buys: 120, sells: 80 } }
    },
    relationships: { dex: { data: { id: "orca" } } }
  });
  assert.equal(normPool.feeTierBps, 25);
  assert.equal(normPool.volumeToReserveRatio, 0.5);
  assert.equal(normPool.txCount24h, 200);

  const candles = normalizeOhlcvCandles([
    [1700086400, 1.1, 1.2, 1.0, 1.15, 50000],
    [1700000000, 1.0, 1.15, 0.95, 1.1, 40000]
  ]);
  assert.equal(candles[0].timestampSec, 1700000000);
  assert.equal(candles[1].timestampSec, 1700086400);
});

test("9. CoinGeckoPoolsClient attaches x-cg-pro-api-key header when configured & caches", async () => {
  let calls = 0;
  let capturedHeaders = null;
  const mockFetch = async (_url, opts) => {
    calls++;
    capturedHeaders = opts.headers;
    return {
      status: 200,
      json: {
        solana: { usd: 90.5, usd_24h_change: 1.2 }
      }
    };
  };
  const client = new CoinGeckoPoolsClient({ proApiKey: "CG-PRO-TEST", fetchFn: mockFetch });
  const a = await client.getMajorSpotPrices();
  const b = await client.getMajorSpotPrices();
  assert.equal(capturedHeaders["x-cg-pro-api-key"], "CG-PRO-TEST");
  assert.equal(a.prices.SOL.usd, 90.5);
  assert.equal(b.cached, true);
  assert.equal(calls, 1);
});

test("10. SolanaVerifier detects immutable safe mint vs active mint authority", async () => {
  const mockRpc = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    if (body.method === "getAccountInfo") {
      return {
        status: 200,
        json: {
          result: {
            value: {
              owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              data: { parsed: { info: { mintAuthority: null, freezeAuthority: null, decimals: 6 } } }
            }
          }
        }
      };
    }
    if (body.method === "getTokenSupply") {
      return { status: 200, json: { result: { value: { decimals: 6, uiAmount: 1000000 } } } };
    }
    return { status: 200, json: { result: 300123456 } };
  };

  const verifier = new SolanaVerifier({ fetchFn: mockRpc });
  const res = await verifier.verifyTokenMint("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN");
  assert.equal(res.rpcReachable, true);
  assert.equal(res.safetyVerdict, "IMMUTABLE_SAFE");
  assert.equal(res.mintRevoked, true);
  assert.equal(res.freezeRevoked, true);
});

test("11. SolanaVerifier validates base58 mint addresses strictly", async () => {
  assert.equal(isValidSolanaMint("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"), true);
  assert.equal(isValidSolanaMint("bad-mint-0OIl"), false);
  const verifier = new SolanaVerifier({ fetchFn: async () => ({ status: 200, json: {} }) });
  await assert.rejects(() => verifier.verifyTokenMint("invalid!"), /Invalid Solana mint/);
});

test("12. Invalid CLMM parameters throw deterministic errors instead of returning NaN", () => {
  assert.throws(() =>
    computeClmmImpermanentLoss({
      entryPrice: 1.5,
      currentPrice: 1.5,
      lowerPrice: 0.8,
      upperPrice: 1.2,
      depositUsd: 1000
    })
  );
  assert.throws(() => backtestLpOnOhlcv({ candles: [SAMPLE_CANDLES[0]] }));
});

test("13. CoinGeckoPoolsClient retries HTTP 429 cleanly before succeeding", async () => {
  let attempt = 0;
  const mockFetch = async () => {
    attempt++;
    if (attempt === 1) return { status: 429, json: {} };
    return {
      status: 200,
      json: { data: [] }
    };
  };
  const client = new CoinGeckoPoolsClient({ fetchFn: mockFetch, cacheTtlMs: 0 });
  const out = await client.getTrendingPools();
  assert.equal(attempt, 2);
  assert.deepEqual(out.pools, []);
});

test("14. HTTP server serves /api/health, /api/markets, /api/analyze/:mint, and /api/backtest", async (t) => {
  const mockCg = {
    async getTrendingPools() {
      return { pools: [], attribution: "CoinGecko API" };
    },
    async getMajorSpotPrices() {
      return { prices: { SOL: { usd: 90, change24h: 1 } } };
    },
    async getTokenPools(mint) {
      return {
        mint,
        pools: [
          {
            poolAddress: "Pool123",
            name: "JUP / USDC 0.25%",
            dexId: "orca",
            feeTierBps: 25,
            baseSymbol: "JUP",
            quoteSymbol: "USDC",
            priceUsd: 1.0,
            reserveUsd: 1_200_000,
            volume24hUsd: 650_000,
            volumeToReserveRatio: 0.54,
            priceChange24hPct: 2.1,
            fdvUsd: 1_000_000_000,
            marketCapUsd: 250_000_000,
            txCount24h: 850
          }
        ]
      };
    },
    async getPoolOhlcv() {
      return { poolAddress: "Pool123", days: 30, candles: SAMPLE_CANDLES };
    }
  };
  const mockSol = {
    async verifyTokenMint(mint) {
      return { mint, rpcReachable: true, slot: 310000000, safetyVerdict: "IMMUTABLE_SAFE", mintRevoked: true, freezeRevoked: true };
    }
  };

  const server = await startServer(0, { cg: mockCg, solana: mockSol });
  t.after(() => server.close());
  const port = server.address().port;

  const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
  assert.equal(health.ok, true);

  const analysis = await fetch(`http://127.0.0.1:${port}/api/analyze/JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN?deposit=2500`).then((r) => r.json());
  assert.equal(analysis.selectedPool.poolAddress, "Pool123");
  assert.equal(analysis.backtest.depositUsd, 2500);
  assert.equal(analysis.slippageCurve.length, 6);
  assert.equal(analysis.stressScenarios.length, 7);
  assert.equal(analysis.solana.safetyVerdict, "IMMUTABLE_SAFE");

  const customBacktest = await fetch(`http://127.0.0.1:${port}/api/backtest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ poolAddress: "Pool123", depositUsd: 5000, lowerPct: -0.15, upperPct: 0.2, feeTierBps: 25, poolReserveUsd: 1200000 })
  }).then((r) => r.json());
  assert.equal(customBacktest.backtest.depositUsd, 5000);
  assert.equal(customBacktest.stressScenarios.length, 7);
});
