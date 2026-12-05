import dns from "node:dns";
import https from "node:https";

dns.setDefaultResultOrder("ipv4first");

const DEFAULT_GECKO_TERMINAL_BASE = "https://api.geckoterminal.com/api/v2";
const DEFAULT_COINGECKO_BASE = "https://api.coingecko.com/api/v3";

export const POPULAR_TRADING_MINTS = Object.freeze([
  {
    symbol: "JUP",
    name: "Jupiter",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    category: "DeFi Core"
  },
  {
    symbol: "BONK",
    name: "Bonk",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    category: "Memecoin"
  },
  {
    symbol: "WIF",
    name: "dogwifhat",
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    category: "Memecoin"
  },
  {
    symbol: "RAY",
    name: "Raydium",
    mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    category: "DEX Bluechip"
  },
  {
    symbol: "PYTH",
    name: "Pyth Network",
    mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
    category: "Oracle"
  }
]);

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function ipv4HttpsJson(urlString, { method = "GET", headers = {}, body = null, timeoutMs = 18000 } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const req = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method,
        family: 4,
        headers: {
          Accept: "application/json",
          "User-Agent": "TailDepthPro-Solana/1.0 (+https://github.com/briantrivo/taildepth-solana)",
          ...headers
        }
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode || 0, json, text });
        });
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Timeout after ${timeoutMs}ms for ${urlString}`)));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

export function inferFeeTierBps(poolName = "", dexId = "") {
  const pctMatch = String(poolName).match(/(\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    if (Number.isFinite(pct) && pct > 0 && pct <= 10) {
      return Math.round(pct * 100);
    }
  }
  const d = String(dexId).toLowerCase();
  if (d.includes("meteora")) return 20;
  if (d.includes("orca") || d.includes("whirlpool")) return 30;
  if (d.includes("pumpswap") || d.includes("pump")) return 25;
  return 25;
}

export function normalizePoolItem(rawPool) {
  const attr = rawPool?.attributes || {};
  const rel = rawPool?.relationships || {};
  const dexId = rel?.dex?.data?.id || "solana-dex";
  const name = attr.name || "Unknown Pool";
  const parts = name.split("/").map((s) => s.trim());
  const baseSymbol = parts[0] || "TOKEN";
  const quoteRaw = (parts[1] || "SOL").split(" ")[0];

  const reserveUsd = Number(attr.reserve_in_usd || 0);
  const volume24hUsd = Number(attr.volume_usd?.h24 || 0);
  const priceUsd = Number(attr.base_token_price_usd || 0);
  const priceChange24hPct = Number(attr.price_change_percentage?.h24 || 0);
  const fdvUsd = Number(attr.fdv_usd || 0);
  const marketCapUsd = Number(attr.market_cap_usd || fdvUsd || 0);
  const buys24h = Number(attr.transactions?.h24?.buys || 0);
  const sells24h = Number(attr.transactions?.h24?.sells || 0);

  return {
    poolAddress: attr.address || rawPool?.id?.replace(/^solana_/, "") || "",
    name,
    dexId,
    feeTierBps: inferFeeTierBps(name, dexId),
    baseSymbol,
    quoteSymbol: quoteRaw,
    priceUsd,
    reserveUsd,
    volume24hUsd,
    volumeToReserveRatio: reserveUsd > 0 ? Number((volume24hUsd / reserveUsd).toFixed(4)) : 0,
    priceChange24hPct,
    fdvUsd,
    marketCapUsd,
    txCount24h: buys24h + sells24h,
    createdAt: attr.pool_created_at || null
  };
}

export function normalizeOhlcvCandles(rawList = []) {
  if (!Array.isArray(rawList)) return [];
  const parsed = rawList
    .map((row) => {
      if (!Array.isArray(row) || row.length < 6) return null;
      const ts = Number(row[0]);
      const open = Number(row[1]);
      const high = Number(row[2]);
      const low = Number(row[3]);
      const close = Number(row[4]);
      const volumeUsd = Number(row[5] || 0);
      if (!Number.isFinite(ts) || !Number.isFinite(close) || close <= 0) return null;
      return {
        timestampSec: ts,
        dateIso: new Date(ts * 1000).toISOString().slice(0, 10),
        open: open > 0 ? open : close,
        high: high > 0 ? high : close,
        low: low > 0 ? low : close,
        close,
        volumeUsd: Number.isFinite(volumeUsd) && volumeUsd >= 0 ? volumeUsd : 0
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampSec - b.timestampSec);

  return parsed;
}

export class CoinGeckoPoolsClient {
  constructor(options = {}) {
    this.geckoTerminalBase = (options.geckoTerminalBase || DEFAULT_GECKO_TERMINAL_BASE).replace(/\/$/, "");
    this.coingeckoBase = (options.coingeckoBase || DEFAULT_COINGECKO_BASE).replace(/\/$/, "");
    this.demoApiKey = options.demoApiKey || process.env.COINGECKO_DEMO_API_KEY || "";
    this.proApiKey = options.proApiKey || process.env.COINGECKO_PRO_API_KEY || "";
    this.fetchFn = options.fetchFn || ipv4HttpsJson;
    this.cacheTtlMs = options.cacheTtlMs ?? 60_000;
    this.cache = new Map();
  }

  _buildHeaders(useCoinGeckoAuth = false) {
    const headers = {};
    if (useCoinGeckoAuth) {
      if (this.proApiKey) headers["x-cg-pro-api-key"] = this.proApiKey;
      else if (this.demoApiKey) headers["x-cg-demo-api-key"] = this.demoApiKey;
    }
    return headers;
  }

  async _cachedFetch(cacheKey, url, { useCoinGeckoAuth = false } = {}) {
    const now = Date.now();
    const hit = this.cache.get(cacheKey);
    if (hit && now - hit.ts < this.cacheTtlMs) {
      return { ...hit.value, cached: true };
    }

    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.fetchFn(url, { headers: this._buildHeaders(useCoinGeckoAuth) });
        if (res.status === 429) {
          await sleep(450 * (attempt + 1));
          continue;
        }
        if (res.status >= 200 && res.status < 300 && res.json) {
          this.cache.set(cacheKey, { ts: Date.now(), value: res.json });
          return { ...res.json, cached: false };
        }
        lastErr = new Error(`HTTP ${res.status} from ${url}`);
      } catch (err) {
        lastErr = err;
        await sleep(300 * (attempt + 1));
      }
    }
    throw lastErr || new Error(`Failed request to ${url}`);
  }

  async getTokenPools(mintAddress, limit = 8) {
    const cleanMint = String(mintAddress || "").trim();
    const url = `${this.geckoTerminalBase}/networks/solana/tokens/${encodeURIComponent(cleanMint)}/pools?page=1`;
    const payload = await this._cachedFetch(`pools:${cleanMint}`, url);
    const list = Array.isArray(payload.data) ? payload.data.slice(0, limit) : [];
    const pools = list
      .map(normalizePoolItem)
      .filter((p) => p.poolAddress && p.reserveUsd > 0)
      .sort((a, b) => b.reserveUsd - a.reserveUsd);

    return {
      mint: cleanMint,
      pools,
      cached: Boolean(payload.cached),
      attribution: "Liquidity pools & DEX volumes powered by CoinGecko Onchain API",
      fetchedAt: new Date().toISOString()
    };
  }

  async getPoolOhlcv(poolAddress, days = 30) {
    const cleanPool = String(poolAddress || "").trim();
    const safeDays = Math.min(90, Math.max(7, Number(days) || 30));
    const url = `${this.geckoTerminalBase}/networks/solana/pools/${encodeURIComponent(cleanPool)}/ohlcv/day?aggregate=1&limit=${safeDays}&currency=usd`;
    const payload = await this._cachedFetch(`ohlcv:${cleanPool}:${safeDays}`, url);
    const list = payload?.data?.attributes?.ohlcv_list || [];
    const candles = normalizeOhlcvCandles(list);

    return {
      poolAddress: cleanPool,
      days: safeDays,
      candles,
      cached: Boolean(payload.cached),
      attribution: "30-day pool OHLCV candles powered by CoinGecko API",
      fetchedAt: new Date().toISOString()
    };
  }

  async getTrendingPools(limit = 8) {
    const url = `${this.geckoTerminalBase}/networks/solana/trending_pools?page=1`;
    const payload = await this._cachedFetch("trending:solana", url);
    const list = Array.isArray(payload.data) ? payload.data.slice(0, limit) : [];
    return {
      pools: list.map(normalizePoolItem),
      cached: Boolean(payload.cached),
      attribution: "Solana trending pools powered by CoinGecko Onchain API",
      fetchedAt: new Date().toISOString()
    };
  }

  async getMajorSpotPrices() {
    const ids = "solana,jupiter-exchange-solana,bonk,dogwifcoin,raydium";
    const url = `${this.coingeckoBase}/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`;
    const payload = await this._cachedFetch("spot:majors", url, { useCoinGeckoAuth: true });
    return {
      prices: {
        SOL: { usd: Number(payload?.solana?.usd || 0), change24h: Number(payload?.solana?.usd_24h_change || 0) },
        JUP: { usd: Number(payload?.["jupiter-exchange-solana"]?.usd || 0), change24h: Number(payload?.["jupiter-exchange-solana"]?.usd_24h_change || 0) },
        BONK: { usd: Number(payload?.bonk?.usd || 0), change24h: Number(payload?.bonk?.usd_24h_change || 0) },
        WIF: { usd: Number(payload?.dogwifcoin?.usd || 0), change24h: Number(payload?.dogwifcoin?.usd_24h_change || 0) },
        RAY: { usd: Number(payload?.raydium?.usd || 0), change24h: Number(payload?.raydium?.usd_24h_change || 0) }
      },
      attribution: "Market spot prices powered by CoinGecko API",
      cached: Boolean(payload.cached),
      fetchedAt: new Date().toISOString()
    };
  }
}
