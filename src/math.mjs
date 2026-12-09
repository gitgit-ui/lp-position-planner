// Fee / impermanent-loss math — pure functions, no network, no key.
// All money is USD. All formulas are the standard constant-product ones;
// the planner applies them to a FULL-RANGE position and labels it as such,
// because concentrated-liquidity IL depends on a price range the API does not
// expose (see docs/API-PROBE.md).
//
// IL derivation (50/50 start, price ratio r = end/start):
//   hold value  V_hold = size * (1 + r) / 2
//   pool value  V_pool = size * sqrt(r)
//   IL% (vs holding) = V_pool / V_hold - 1 = 2*sqrt(r) / (1 + r) - 1
//   IL$ (cost vs holding) = V_hold - V_pool = V_hold * |IL%|
// Fee income: position share = size / (reserve + size), fees = share * volume * tier.

export function ilPct(r) {
  if (!(r > 0) || !Number.isFinite(r)) return null;
  return (2 * Math.sqrt(r)) / (1 + r) - 1;
}

export function holdValue(size, r) {
  if (!(size > 0) || !(r > 0)) return null;
  return (size * (1 + r)) / 2;
}

export function poolValue(size, r) {
  if (!(size > 0) || !(r > 0)) return null;
  return size * Math.sqrt(r);
}

/** Dollar cost of IL vs simply holding, always >= 0 (a cost). Null on bad input. */
export function ilDollars(size, r) {
  const hv = holdValue(size, r);
  const pct = ilPct(r);
  if (hv === null || pct === null) return null;
  return hv * Math.abs(pct);
}

export function poolShare(size, reserve) {
  if (!(size > 0) || !(reserve > 0)) return null;
  return size / (reserve + size);
}

/** Fee income for the position over the window. Null if any input is missing. */
export function feeIncome(size, reserve, volume, tier) {
  const share = poolShare(size, reserve);
  if (share === null || !(volume >= 0) || !(tier > 0)) return null;
  return share * volume * tier;
}

/**
 * Max peak-to-trough fall over a series of closes (oldest first).
 * Returns { pct, peak, trough } with pct in [0, 1). Null on < 2 closes.
 */
export function maxDrawdown(closes) {
  const xs = (closes || []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (xs.length < 2) return null;
  let peak = xs[0];
  let best = { pct: 0, peak: xs[0], trough: xs[0] };
  for (const c of xs) {
    if (c > peak) peak = c;
    const dd = (peak - c) / peak;
    if (dd > best.pct) best = { pct: dd, peak, trough: c };
  }
  return best;
}

/**
 * Pick the window rows from daily OHLCV rows (each [ts, open, high, low, close,
 * volume], any order). A "complete day" is any UTC date strictly before the UTC
 * date of dataAsOf — today's row is partial and is dropped. Returns the last
 * `days` complete rows (oldest first) plus aggregates, or null if too few rows.
 */
export function windowRows(dailyRows, days, dataAsOf) {
  const asOf = new Date(dataAsOf);
  if (Number.isNaN(asOf.getTime())) return null;
  const asOfDay = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  const dayOf = (ts) => {
    const d = new Date(ts * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  };
  const complete = (dailyRows || [])
    .filter((r) => Array.isArray(r) && r.length >= 6 && dayOf(r[0]) < asOfDay)
    .sort((a, b) => a[0] - b[0]);
  if (complete.length < days) return null;
  const rows = complete.slice(-days);
  return {
    rows,
    days: rows.length,
    startDate: new Date(rows[0][0] * 1000).toISOString().slice(0, 10),
    endDate: new Date(rows[rows.length - 1][0] * 1000).toISOString().slice(0, 10),
    startPrice: rows[0][1], // open of first day
    endPrice: rows[rows.length - 1][4], // close of last day
    priceRatio: rows[rows.length - 1][4] / rows[0][1],
    volume: rows.reduce((s, r) => s + (r[5] || 0), 0),
    high: Math.max(...rows.map((r) => r[2])),
    low: Math.min(...rows.map((r) => r[3])),
    closes: rows.map((r) => r[4]),
  };
}
