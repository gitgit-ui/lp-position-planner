// API clients — plain fetch, zero dependencies.
//   Coingecko API (Pro host with a key, public host without) — the core source:
//     pools megafilter (birth list), token pools (migration / birth check),
//     single pool (launchpad_details for Pump.fun bonding curves).
//   GeckoTerminal (api.geckoterminal.com, keyless) — Coingecko's onchain API:
//     daily pool OHLCV history (the "traded on day N" record).
// The fetch function is injectable: the record script can route Coingecko calls
// through the connector helper (`--via-helper`) on machines where the key is
// held by the connector instead of in the environment. Production (server/CLI)
// uses plain fetch and needs no key at all — it reads the recorded snapshot.
import { fetchJSON } from './util.mjs';

const CG_BASE = 'https://api.coingecko.com/api/v3';
const CG_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const GT_BASE = 'https://api.geckoterminal.com/api/v2';

function qp(params) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null) s.set(k, String(v));
  }
  const str = s.toString();
  return str ? `?${str}` : '';
}

export class CoingeckoClient {
  constructor(apiKey, fetchFn = fetchJSON) {
    this.apiKey = apiKey || null;
    this.fetchJSON = fetchFn;
    // Host by key: a key means the Pro host (the hackathon Analyst key is a
    // Pro key — verified live 2026-12-07/08: /ping answers 200 on pro-api).
    // No key means the public host, whose endpoints work keyless.
    this.base = this.apiKey ? CG_PRO_BASE : CG_BASE;
    this.keyHeader = 'x-cg-pro-api-key';
    this.hostSettled = !this.apiKey;
  }

  headers() {
    return this.apiKey ? { [this.keyHeader]: this.apiKey } : {};
  }

  async get(path, params) {
    const attempt = () => this.fetchJSON(`${this.base}${path}${qp(params)}`, { headers: this.headers() });
    try {
      const out = await attempt();
      this.hostSettled = true;
      return out;
    } catch (e) {
      if (!this.apiKey || this.hostSettled) throw e;
      const code = e.body?.status?.error_code ?? e.body?.error_code;
      const wrongHost = e.status === 400 && code === 10010;
      const wrongPlan = e.status === 401;
      if (!wrongHost && !wrongPlan) throw e;
      if (this.base === CG_PRO_BASE) {
        this.base = CG_BASE;
        this.keyHeader = 'x-cg-demo-api-key';
      } else {
        this.base = CG_PRO_BASE;
        this.keyHeader = 'x-cg-pro-api-key';
      }
      this.hostSettled = true;
      return await attempt();
    }
  }

  ping() {
    return this.get('/ping');
  }

  /** Pools megafilter — Analyst plan only. Sorted/filtered server-side.
   *  Params: networks, dexes, sort, pool_created_hour_min/max, page, include. */
  megafilter(params) {
    return this.get('/onchain/pools/megafilter', params);
  }

  /** All pools for a token, most liquid first. */
  tokenPools(mint, page = 1) {
    return this.get(`/onchain/networks/solana/tokens/${mint}/pools`, { page });
  }

  /** One pool — the only place `launchpad_details` (Pump.fun graduation) appears. */
  pool(poolAddress) {
    return this.get(`/onchain/networks/solana/pools/${poolAddress}`);
  }
}

export class GeckoTerminalClient {
  constructor(fetchFn = fetchJSON) {
    this.fetchJSON = fetchFn;
  }

  async get(path, params) {
    return this.fetchJSON(`${GT_BASE}${path}${qp(params)}`);
  }

  /** Daily OHLCV for a pool: { ohlcv_list: [[ts, o, h, l, c, v], ...] }.
   *  Only days with trading activity return a row. */
  poolOhlcv(poolAddress, { limit = 60 } = {}) {
    return this.get(`/networks/solana/pools/${poolAddress}/ohlcv/day`, {
      aggregate: 1,
      limit,
    });
  }
}
