// Plan computation — pure, from a recorded snapshot. No network, no key.
// A pool is ranked only if every number it needs is present; a pool missing
// volume history or reserve is returned with `excluded` + reason, never
// estimated around. The fee tier comes from the API when the API supplies one
// (pool.fee_tier, in percent — e.g. 0.01 means 0.01%); otherwise it is a
// user-set ASSUMPTION (the API returns null for most Solana pools — see
// docs/API-PROBE.md). Every result carries the tier it was computed with and
// where it came from, plus a sensitivity table at 0.05% / 0.25% / 1%.

import { feeIncome, holdValue, ilDollars, ilPct, maxDrawdown, poolShare, poolValue, windowRows } from './math.mjs';

export const FEE_TIERS = [0.0005, 0.0025, 0.01];
export const DEFAULT_FEE_TIER = 0.0025;
export const WINDOWS = [7, 30];

export function computePlan(snapshot, { pair = 'SOL/USDC', size = 1000, feeTier = DEFAULT_FEE_TIER, windowDays = 30 } = {}) {
  const pairData = (snapshot.pairs || []).find((p) => p.pair === pair);
  if (!pairData) return { error: `pair ${pair} not in snapshot` };
  if (!(size > 0)) return { error: `position size must be > 0` };
  if (!(feeTier > 0)) return { error: `fee tier must be > 0` };

  // The price move is a property of the PAIR: use the pair price series for
  // r, drawdown and high/low. Per-pool OHLCV is used ONLY for that pool's
  // window volume — a pool whose base token is the stablecoin has a flat ~$1
  // price series that would fake IL to ~0 (see docs/API-PROBE.md §6).
  const pw = windowRows(pairData.price_ohlcv_daily || [], windowDays, snapshot.data_as_of);
  if (!pw) return { error: `pair ${pair} has no price history for a ${windowDays}d window` };
  const r = pw.priceRatio;
  const il = ilPct(r);
  const ilUsd = ilDollars(size, r);
  const hv = holdValue(size, r);
  const pv = poolValue(size, r);
  const dd = maxDrawdown(pw.closes);
  const priceWindow = { days: pw.days, startDate: pw.startDate, endDate: pw.endDate, startPrice: pw.startPrice, endPrice: pw.endPrice, priceRatio: r, high: pw.high, low: pw.low };

  const pools = [];
  let totalVolume = 0;
  for (const pool of pairData.pools || []) {
    const w = windowRows(pool.ohlcv_daily || [], windowDays, snapshot.data_as_of);
    if (!w) {
      pools.push({ ...poolBase(pool), excluded: `not enough complete daily rows for a ${windowDays}d window` });
      continue;
    }
    if (!(pool.reserve_usd > 0)) {
      pools.push({ ...poolBase(pool), excluded: 'no current reserve from the API' });
      continue;
    }
    const share = poolShare(size, pool.reserve_usd);
    // API tier (percent) wins when present; otherwise the user's assumption.
    const tierUsed = pool.fee_tier != null ? pool.fee_tier / 100 : feeTier;
    const tierSource = pool.fee_tier != null ? 'api' : 'assumption';
    const fees = feeIncome(size, pool.reserve_usd, w.volume, tierUsed);
    totalVolume += w.volume;
    pools.push({
      ...poolBase(pool),
      window: { ...priceWindow, volume: w.volume },
      reserveUsd: pool.reserve_usd,
      h24VolumeUsd: pool.h24_volume_usd,
      share,
      feeTier: tierUsed,
      feeTierSource: tierSource,
      feeIncome: fees,
      feeSensitivity: Object.fromEntries(FEE_TIERS.map((t) => [String(t), feeIncome(size, pool.reserve_usd, w.volume, t)])),
      ilPct: il,
      ilDollars: ilUsd,
      holdValue: hv,
      positionValue: pv,
      netVsHold: fees - ilUsd,
      netVsStart: fees + (pv - size),
      maxDrawdown: dd,
    });
  }
  for (const p of pools) {
    if (!p.excluded && totalVolume > 0) p.volumeShare = p.window.volume / totalVolume;
  }
  const ranked = pools.filter((p) => !p.excluded).sort((a, b) => b.netVsHold - a.netVsHold);
  return {
    pair,
    size,
    feeTier,
    feeTierNote: 'Per-pool tier: from the CoinGecko API when supplied (in percent), otherwise the user-set assumption — CoinGecko returns null for the fee tier on most Solana pools. See docs/API-PROBE.md.',
    windowDays,
    generatedAt: snapshot.generated_at,
    dataAsOf: snapshot.data_as_of,
    pools,
    ranked,
    best: ranked[0] || null,
  };
}

function poolBase(pool) {
  return {
    dex: pool.dex,
    address: pool.address,
    name: pool.name,
    poolCreatedAt: pool.pool_created_at,
    feeTierFromApi: pool.fee_tier ?? null,
  };
}
