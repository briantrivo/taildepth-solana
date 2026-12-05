import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CoinGeckoPoolsClient, POPULAR_TRADING_MINTS } from "./coingeckoPools.mjs";
import {
  backtestLpOnOhlcv,
  buildStressScenarios,
  computeExecutionSlippageCurve
} from "./lpMath.mjs";
import { SolanaVerifier, isValidSolanaMint } from "./solanaVerifier.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "../web");

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

export function createTailDepthApp(deps = {}) {
  const cg = deps.cg || new CoinGeckoPoolsClient();
  const solana = deps.solana || new SolanaVerifier();
  const webDir = deps.webDir || WEB_DIR;

  return async function handleRequest(req, res) {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        });
        res.end();
        return;
      }

      const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      const p = url.pathname;

      if (req.method === "GET" && (p === "/" || p === "/index.html")) {
        const html = fs.readFileSync(path.join(webDir, "index.html"), "utf8");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      if (req.method === "GET" && p === "/icon.svg") {
        const svg = fs.readFileSync(path.join(webDir, "icon.svg"), "utf8");
        res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8" });
        res.end(svg);
        return;
      }

      if (req.method === "GET" && p === "/api/health") {
        return sendJson(res, 200, {
          ok: true,
          service: "TailDepth Pro",
          timestamp: new Date().toISOString()
        });
      }

      if (req.method === "GET" && p === "/api/markets") {
        const [trendingRes, spotRes] = await Promise.allSettled([
          cg.getTrendingPools(6),
          cg.getMajorSpotPrices()
        ]);
        return sendJson(res, 200, {
          popularMints: POPULAR_TRADING_MINTS,
          trendingPools: trendingRes.status === "fulfilled" ? trendingRes.value.pools : [],
          spotPrices: spotRes.status === "fulfilled" ? spotRes.value.prices : {},
          attribution: "Market prices, DEX pools & 30-day OHLCV powered by CoinGecko API"
        });
      }

      if (req.method === "GET" && p.startsWith("/api/analyze/")) {
        const mint = decodeURIComponent(p.slice("/api/analyze/".length)).trim();
        if (!isValidSolanaMint(mint)) {
          return sendJson(res, 400, { error: "Invalid Solana token mint address" });
        }

        const days = Math.min(90, Math.max(7, Number(url.searchParams.get("days")) || 30));
        const depositUsd = Math.max(10, Number(url.searchParams.get("deposit")) || 1000);
        const lowerPct = Number(url.searchParams.get("lowerPct") ?? -0.2);
        const upperPct = Number(url.searchParams.get("upperPct") ?? 0.25);
        const requestedPool = (url.searchParams.get("pool") || "").trim();

        const [poolsRes, solanaRes] = await Promise.all([
          cg.getTokenPools(mint, 8),
          solana.verifyTokenMint(mint).catch((err) => ({
            mint,
            rpcReachable: false,
            safetyVerdict: "RPC_UNAVAILABLE",
            error: err.message
          }))
        ]);

        const pools = poolsRes.pools || [];
        if (pools.length === 0) {
          return sendJson(res, 404, {
            error: `No active Solana DEX pools found on CoinGecko Onchain for mint ${mint}`,
            solana: solanaRes
          });
        }

        const selectedPool = pools.find((item) => item.poolAddress === requestedPool) || pools[0];
        const ohlcvRes = await cg.getPoolOhlcv(selectedPool.poolAddress, days);
        const candles = ohlcvRes.candles || [];

        const backtest = candles.length >= 2
          ? backtestLpOnOhlcv({
              candles,
              depositUsd,
              lowerPct,
              upperPct,
              feeTierBps: selectedPool.feeTierBps,
              poolReserveUsd: selectedPool.reserveUsd
            })
          : null;

        const slippageCurve = computeExecutionSlippageCurve({
          reserveUsd: selectedPool.reserveUsd,
          feeTierBps: selectedPool.feeTierBps
        });

        const stressScenarios = backtest
          ? buildStressScenarios({
              entryPrice: backtest.entryPrice,
              lowerPrice: backtest.lowerPrice,
              upperPrice: backtest.upperPrice,
              depositUsd,
              estimatedFeesUsd: backtest.totalFeesUsd
            })
          : [];

        return sendJson(res, 200, {
          mint,
          selectedPool,
          pools,
          ohlcv: ohlcvRes,
          backtest,
          slippageCurve,
          stressScenarios,
          solana: solanaRes,
          attribution: "Pool reserves, volumes & daily OHLCV powered by CoinGecko API"
        });
      }

      if (req.method === "POST" && p === "/api/backtest") {
        const body = await readJsonBody(req);
        const poolAddress = String(body.poolAddress || "").trim();
        const days = Math.min(90, Math.max(7, Number(body.days) || 30));
        const depositUsd = Math.max(10, Number(body.depositUsd) || 1000);
        const lowerPct = Number(body.lowerPct ?? -0.2);
        const upperPct = Number(body.upperPct ?? 0.25);
        const feeTierBps = Number(body.feeTierBps) || 25;
        const poolReserveUsd = Number(body.poolReserveUsd) || 500_000;

        let candles = Array.isArray(body.candles) ? body.candles : null;
        if (!candles) {
          if (!poolAddress) {
            return sendJson(res, 400, { error: "Provide poolAddress or candles array" });
          }
          const ohlcvRes = await cg.getPoolOhlcv(poolAddress, days);
          candles = ohlcvRes.candles;
        }

        const backtest = backtestLpOnOhlcv({
          candles,
          depositUsd,
          lowerPct,
          upperPct,
          feeTierBps,
          poolReserveUsd
        });

        const stressScenarios = buildStressScenarios({
          entryPrice: backtest.entryPrice,
          lowerPrice: backtest.lowerPrice,
          upperPrice: backtest.upperPrice,
          depositUsd,
          estimatedFeesUsd: backtest.totalFeesUsd
        });

        return sendJson(res, 200, {
          poolAddress,
          backtest,
          stressScenarios,
          slippageCurve: computeExecutionSlippageCurve({ reserveUsd: poolReserveUsd, feeTierBps }),
          attribution: "Backtest OHLCV powered by CoinGecko API"
        });
      }

      return sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || String(err) });
    }
  };
}

export function startServer(port = Number(process.env.PORT || 8799), deps = {}) {
  const handler = createTailDepthApp(deps);
  const server = http.createServer(handler);
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      resolve(server);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8799);
  startServer(port).then(() => {
    console.log(`TailDepth Pro running on http://127.0.0.1:${port}`);
  });
}
