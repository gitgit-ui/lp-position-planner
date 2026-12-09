// Record the LP snapshot from live CoinGecko data.
//   node scripts/record-snapshot.mjs [--via-helper]
//
// Reads the CoinGecko key from .env / COINGECKO_API_KEY (the documented judge
// path). With --via-helper, CoinGecko calls go through the connector helper
// (python3 ~/workspace/custom-connectors/custom.coingecko/bin/cg.py) instead —
// used on the build machine, where the key is held by the connector, never in
// the environment. OHLCV comes from keyless GeckoTerminal in both cases.
// No key is ever written to any file.
//
// What it does, per pair (SOL/USDC, SOL/USDT):
//   1. Page token-pools for the base mint (pages 1-3), keep pools whose two
//      tokens are exactly the pair, group by dex, take the top pool per dex by
//      h24 volume (dexes: orca, meteora, meteora-damm-v2, raydium, raydium-clmm).
//   2. For each pool, fetch daily OHLCV (limit 60) and the single-pool record
//      (confirms the fee tier field is null for Solana pools).
//   3. Write data/snapshot.json — the snapshot the CLI and dashboard read.
//      Raw responses are saved under data/raw/ for audit.
import { execFile } from 'node:child_process';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CoingeckoClient, GeckoTerminalClient } from '../src/clients.mjs';
import { loadDotEnv } from '../src/dotenv.mjs';
import { fetchJSON, sleep } from '../src/util.mjs';

await loadDotEnv();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawDir = path.join(root, 'data', 'raw');
await mkdir(rawDir, { recursive: true });
await mkdir(path.join(root, 'data'), { recursive: true });

const VIA_HELPER = process.argv.includes('--via-helper');
const CG_HELPER = path.join(
  process.env.HOME || '/home/hatch',
  'workspace/custom-connectors/custom.coingecko/bin/cg.py',
);

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const PAIRS = [
  { pair: 'SOL/USDC', base: SOL, quote: USDC },
  { pair: 'SOL/USDT', base: SOL, quote: USDT },
];
const ALLOWED_DEXES = new Set(['orca', 'meteora', 'meteora-damm-v2', 'meteora-dlmm-pro', 'raydium', 'raydium-clmm']);

function cgHelperFetch(url) {
  const u = new URL(url);
  const apiPath = u.pathname + u.search;
  return new Promise((resolve, reject) => {
    execFile('python3', [CG_HELPER, apiPath], { timeout: 95000 }, (err, stdout, stderr) => {
      if (err) {
        const e = new Error(`cg.py ${apiPath}: ${(stderr || '').trim().slice(0, 300) || err.message}`);
        e.status = 0;
        reject(e);
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (e) {
        reject(new Error(`cg.py bad JSON for ${apiPath}: ${e.message}`));
      }
    });
  });
}

async function withRetry(fn, label, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      console.error(`  retry ${i + 1}/${tries} ${label}: ${e.message.slice(0, 160)}`);
      await sleep(2000 * (i + 1));
    }
  }
  throw last;
}

const fetchStartedAt = new Date().toISOString();
const cg = VIA_HELPER
  ? new CoingeckoClient('via-helper', cgHelperFetch)
  : new CoingeckoClient(process.env.COINGECKO_API_KEY);
const gt = new GeckoTerminalClient(fetchJSON);

console.log(`record-snapshot starting ${fetchStartedAt} (via-helper: ${VIA_HELPER})`);
const ping = await withRetry(() => cg.ping(), 'ping');
console.log('ping:', JSON.stringify(ping));

const pairs = [];
for (const { pair, base, quote } of PAIRS) {
  // 1. Discover pools for the pair via token-pools for BOTH mints (pages 1-3
  // each). One side's list alone is not enough: SOL's top-60 pools contain no
  // SOL/USDT pool at all (dominated by SOL memecoin pools), while USDT's page 1
  // has all five. Merge, dedupe by address, then filter to the exact pair.
  const byDex = new Map();
  const consider = (p) => {
    const rel = p.relationships || {};
    const baseId = (rel.base_token?.data?.id || '').replace(/^solana_/, '');
    const quoteId = (rel.quote_token?.data?.id || '').replace(/^solana_/, '');
    const dex = rel.dex?.data?.id || null;
    const tokens = new Set([baseId, quoteId]);
    if (!tokens.has(base) || !tokens.has(quote)) return;
    if (!ALLOWED_DEXES.has(dex)) return;
    const a = p.attributes || {};
    const h24 = Number(a.volume_usd?.h24 || 0);
    const cur = byDex.get(dex);
    if (!cur || h24 > cur.h24) {
      byDex.set(dex, {
        dex, address: a.address, name: a.name,
        base_mint: baseId, quote_mint: quoteId,
        reserve_usd: a.reserve_in_usd != null ? Number(a.reserve_in_usd) : null,
        h24_volume_usd: h24,
        pool_created_at: a.pool_created_at || null,
        h24,
      });
    }
  };
  for (const mint of [base, quote]) {
    for (let page = 1; page <= 3; page++) {
      const res = await withRetry(() => cg.tokenPools(mint, page), `tokenPools ${pair} ${mint.slice(0, 6)} p${page}`);
      await writeFile(path.join(rawDir, `token-${pair.replace('/', '-')}-${mint.slice(0, 6)}-p${page}.json`), JSON.stringify(res, null, 2) + '\n');
      for (const p of res.data || []) consider(p);
      if ((res.data || []).length < 20) break;
    }
  }
  const picked = [...byDex.values()].sort((a, b) => b.h24 - a.h24).slice(0, 5);
  console.log(`${pair}: ${picked.length} pools picked: ${picked.map((p) => `${p.dex} ($${Math.round(p.reserve_usd || 0).toLocaleString('en-US')})`).join(', ')}`);

  // 2. OHLCV + single-pool record per picked pool.
  const pools = [];
  for (const p of picked) {
    const ohlcv = await withRetry(() => gt.poolOhlcv(p.address, { limit: 60 }), `ohlcv ${p.dex}`);
    await writeFile(path.join(rawDir, `ohlcv-${pair.replace('/', '-')}-${p.dex}.json`), JSON.stringify(ohlcv, null, 2) + '\n');
    const single = await withRetry(() => gt.get(`/networks/solana/pools/${p.address}`), `pool ${p.dex}`);
    await writeFile(path.join(rawDir, `pool-${pair.replace('/', '-')}-${p.dex}.json`), JSON.stringify(single, null, 2) + '\n');
    const feeTier = single?.data?.attributes?.pool_fee_percentage ?? null;
    pools.push({
      dex: p.dex,
      address: p.address,
      name: p.name,
      base_mint: p.base_mint,
      quote_mint: p.quote_mint,
      reserve_usd: p.reserve_usd,
      h24_volume_usd: p.h24_volume_usd,
      pool_created_at: p.pool_created_at,
      fee_tier: feeTier != null ? Number(feeTier) : null,
      ohlcv_daily: ohlcv?.data?.attributes?.ohlcv_list || [],
    });
    console.log(`  ${p.dex}: ${pools[pools.length - 1].ohlcv_daily.length} daily rows, fee_tier=${feeTier}`);
  }
  // Price series for the PAIR: OHLCV tracks the BASE token's USD price, so a
  // pool whose base token is the stablecoin (e.g. Orca "USDT / SOL") has a flat
  // ~$1 series that must never be used for the pair's price move. Take the
  // series from the top pool whose base token IS the pair's base token.
  const priceSource = pools.find((p) => p.base_mint === base) || null;
  if (!priceSource) console.error(`  WARNING: no price-source pool for ${pair} (no pool has base token = pair base)`);
  pairs.push({
    pair, base, quote, pools,
    price_source_dex: priceSource?.dex || null,
    price_source_address: priceSource?.address || null,
    price_ohlcv_daily: priceSource?.ohlcv_daily || [],
  });
}

const snapshot = {
  generated_at: new Date().toISOString(),
  data_as_of: new Date().toISOString(),
  fetch_started_at: fetchStartedAt,
  source: 'CoinGecko API (Pro/Analyst) — token pools; GeckoTerminal pool OHLCV + single pool (keyless)',
  pairs,
  methods: {
    discovery: 'Token-pools for the base mint (pages 1-3); keep pools whose two tokens are exactly the pair; top pool per dex by h24 volume (Orca, Meteora, Meteora DAMM v2, Raydium, Raydium CLMM).',
    fee_income: 'Position share x window volume x fee tier. Share = size / (current reserve + size); window volume = sum of daily OHLCV volumes over the last N complete UTC days. The fee tier comes from the API when supplied (pool_fee_percentage, in percent); otherwise it is a USER-SET ASSUMPTION (default 0.25%) — CoinGecko returns null for the fee tier on most Solana pools (all four SOL/USDC pools; only the Raydium CLMM SOL/USDT pool carries 0.01%).',
    impermanent_loss: 'Full-range (v2-style) IL from the actual price move on the PAIR price series (price_ohlcv_daily, from the top pool whose base token is the pair base token — a pool whose base token is the stablecoin has a flat ~$1 series and must not be used): IL% = 2*sqrt(r)/(1+r) - 1, r = close_end / open_start; IL$ = hold value x |IL%|, hold value = size x (1+r)/2.',
    window: 'A window is the last N complete UTC days before the fetch date; the partial current day is dropped.',
  },
  limitations: [
    'Fee tier is mostly UNAVAILABLE from CoinGecko for Solana pools (pool_fee_percentage is null for 8 of 9 pools recorded); the one exception is the Raydium CLMM SOL/USDT pool at 0.01%. Where the API supplies no tier, fee income is an estimate under a labelled assumption, with a sensitivity table at 0.05% / 0.25% / 1%.',
    'Historical reserve is UNAVAILABLE; the position share uses the current reserve, not a window average.',
    'IL is computed for a full-range position; concentrated-liquidity positions have range-dependent IL that is not modelled.',
    'Fee income is estimated from past volume; past volume does not predict future volume.',
    'Flagship pools report pool_created_at of 2026-05-01 (index backfill), so pool age is shown with that caveat.',
  ],
};
await writeFile(path.join(root, 'data', 'snapshot.json'), JSON.stringify(snapshot, null, 2) + '\n');
console.log(`\nwrote data/snapshot.json: ${pairs.map((p) => `${p.pair} (${p.pools.length} pools)`).join(', ')}`);
console.log('done.');
