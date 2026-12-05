import { ipv4HttpsJson } from "./coingeckoPools.mjs";

const DEFAULT_SOLANA_RPC = "https://api.mainnet-beta.solana.com";
const SOLANA_MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidSolanaMint(address) {
  return SOLANA_MINT_REGEX.test(String(address || "").trim());
}

export class SolanaVerifier {
  constructor(options = {}) {
    this.rpcUrl = options.rpcUrl || process.env.SOLANA_RPC_URL || DEFAULT_SOLANA_RPC;
    this.fetchFn = options.fetchFn || ipv4HttpsJson;
    this.cacheTtlMs = options.cacheTtlMs ?? 45_000;
    this.cache = new Map();
  }

  async _rpcCall(method, params) {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    const res = await this.fetchFn(this.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      timeoutMs: 12000
    });
    if (res.status < 200 || res.status >= 300 || !res.json) {
      throw new Error(`Solana RPC HTTP ${res.status} on ${method}`);
    }
    if (res.json.error) {
      throw new Error(`Solana RPC error on ${method}: ${res.json.error.message || JSON.stringify(res.json.error)}`);
    }
    return res.json.result;
  }

  async verifyTokenMint(mintAddress) {
    const cleanMint = String(mintAddress || "").trim();
    if (!isValidSolanaMint(cleanMint)) {
      throw new Error(`Invalid Solana mint address: ${cleanMint}`);
    }

    const now = Date.now();
    const hit = this.cache.get(cleanMint);
    if (hit && now - hit.ts < this.cacheTtlMs) {
      return { ...hit.value, cached: true };
    }

    const [acctSettled, supplySettled, slotSettled] = await Promise.allSettled([
      this._rpcCall("getAccountInfo", [cleanMint, { encoding: "jsonParsed" }]),
      this._rpcCall("getTokenSupply", [cleanMint]),
      this._rpcCall("getSlot", [])
    ]);

    const acctVal = acctSettled.status === "fulfilled" ? acctSettled.value : null;
    const supplyVal = supplySettled.status === "fulfilled" ? supplySettled.value : null;
    const slotVal = slotSettled.status === "fulfilled" ? slotSettled.value : null;

    const info = acctVal?.value?.data?.parsed?.info || {};
    const tokenProgram = acctVal?.value?.owner || null;
    const mintAuthority = info.mintAuthority ?? null;
    const freezeAuthority = info.freezeAuthority ?? null;
    const decimals = info.decimals ?? supplyVal?.value?.decimals ?? null;
    const supplyUi = supplyVal?.value?.uiAmount ?? null;
    const rpcReachable = Boolean(acctVal || supplyVal || slotVal !== null);

    const mintRevoked = rpcReachable ? mintAuthority === null : null;
    const freezeRevoked = rpcReachable ? freezeAuthority === null : null;

    let safetyVerdict = "RPC_UNAVAILABLE";
    if (rpcReachable) {
      if (mintRevoked && freezeRevoked) safetyVerdict = "IMMUTABLE_SAFE";
      else if (!mintRevoked) safetyVerdict = "MINT_AUTHORITY_ACTIVE";
      else safetyVerdict = "FREEZE_AUTHORITY_ACTIVE";
    }

    const result = {
      mint: cleanMint,
      rpcEndpoint: this.rpcUrl,
      rpcReachable,
      slot: slotVal,
      tokenProgram,
      decimals,
      supplyUi,
      mintAuthority,
      freezeAuthority,
      mintRevoked,
      freezeRevoked,
      safetyVerdict,
      verifiedAt: new Date().toISOString()
    };

    if (rpcReachable) {
      this.cache.set(cleanMint, { ts: Date.now(), value: result });
    }
    return { ...result, cached: false };
  }
}
