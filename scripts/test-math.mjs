// Tests for the fee / IL math — hand-verified cases, no network.
// IL textbook values: a 2x (or 0.5x) move costs 5.72% vs holding; a 4x (or
// 0.25x) move costs 20%; no move costs 0. The Orca case uses live numbers from
// the 2026-12-08 probe (docs/API-PROBE.md), re-derived here step by step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feeIncome, holdValue, ilDollars, ilPct, maxDrawdown, poolShare, poolValue, windowRows } from '../src/math.mjs';
import { computePlan } from '../src/plan.mjs';

const approx = (got, want, tol = 1e-9) => assert.ok(Math.abs(got - want) <= tol, `got ${got}, want ${want} ± ${tol}`);

test('IL% matches textbook values', () => {
  approx(ilPct(1), 0);
  approx(ilPct(2), -0.057190958417936644, 1e-12);
  approx(ilPct(0.5), -0.057190958417936644, 1e-12);
  approx(ilPct(4), -0.2, 1e-12);
  approx(ilPct(0.25), -0.2, 1e-12);
  assert.equal(ilPct(2), ilPct(0.5), 'IL is symmetric in r and 1/r');
  assert.equal(ilPct(0), null);
  assert.equal(ilPct(-1), null);
});

test('hold value, pool value and IL$ are consistent', () => {
  // size 1000, price halves (r = 0.5): hold = 750, pool = 707.11, IL$ = 42.89
  approx(holdValue(1000, 0.5), 750);
  approx(poolValue(1000, 0.5), 707.1067811865476, 1e-9);
  approx(ilDollars(1000, 0.5), 42.893218813452476, 1e-9);
  assert.equal(ilDollars(1000, 1), 0);
});

test('pool share and fee income on round numbers', () => {
  approx(poolShare(1000, 100000), 1000 / 101000);
  // share 1000/101000 of $1,000,000 volume at 0.25% = $24.7525
  approx(feeIncome(1000, 100000, 1000000, 0.0025), 24.75247524752475, 1e-9);
  assert.equal(feeIncome(1000, null, 1000000, 0.0025), null);
  assert.equal(feeIncome(1000, 100000, 1000000, 0), null);
});

test('max drawdown from daily closes', () => {
  const dd = maxDrawdown([100, 110, 105, 90, 95, 80]);
  approx(dd.pct, (110 - 80) / 110, 1e-12);
  assert.equal(dd.peak, 110);
  assert.equal(dd.trough, 80);
  assert.equal(maxDrawdown([100]), null);
  approx(maxDrawdown([100, 100, 100]).pct, 0);
});

test('window rows drop the partial today row and take the last N complete days', () => {
  // rows: [ts, open, high, low, close, volume]; data as of 2026-12-08 09:30 UTC
  const day = (d) => Date.UTC(2026, 11, d) / 1000;
  const rows = [5, 6, 7, 8].map((d) => [day(d), 100 + d, 101 + d, 99 + d, 100 + d, 1000 * d]);
  const w = windowRows(rows, 2, '2026-12-08T09:30:00.000Z');
  assert.equal(w.days, 2);
  assert.equal(w.startDate, '2026-12-06');
  assert.equal(w.endDate, '2026-12-07');
  assert.equal(w.startPrice, 106);
  assert.equal(w.endPrice, 107);
  assert.equal(w.volume, 13000);
  assert.equal(windowRows(rows, 9, '2026-12-08T09:30:00.000Z'), null);
});

test('Orca SOL/USDC 30d — live probe numbers re-derived', () => {
  // From the 2026-12-08 probe (data/raw/gt-orca-ohlcv-day.json): 30 complete daily
  // rows Nov 9–Dec 7 sum to $2,881,400,721; open Nov 9 $86.3379, close Dec 7
  // $59.2451, ratio 0.68627; reserve $14,346,876.17; size $1,000.
  const snapshot = {
    generated_at: '2026-12-08T09:30:00.000Z',
    data_as_of: '2026-12-08T09:30:00.000Z',
    pairs: [{
      pair: 'SOL/USDC',
      price_source_dex: 'orca',
      price_ohlcv_daily: [
        [Date.UTC(2026, 10, 9) / 1000, 86.33794166162596, 88.4186072520921, 84.3672456575682, 86.72081401359817, 88487269],
        [Date.UTC(2026, 11, 7) / 1000, 61.22615358861111, 62.985579302712296, 58.8538977800723, 59.24508386173823, 94388748],
      ],
      pools: [{
        dex: 'orca', address: 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE', name: 'SOL / USDC',
        reserve_usd: 14346876.1716, h24_volume_usd: 81176825.66, pool_created_at: '2026-05-01T00:00:06Z',
        fee_tier: null,
        ohlcv_daily: [
          [Date.UTC(2026, 10, 9) / 1000, 86.33794166162596, 88.4186072520921, 84.3672456575682, 86.72081401359817, 88487269],
          [Date.UTC(2026, 11, 7) / 1000, 61.22615358861111, 62.985579302712296, 58.8538977800723, 59.24508386173823, 94388748],
        ],
      }],
    }],
  };
  // Window trick: only 2 rows in the fixture, so plan with windowDays 2 and
  // override the aggregates by hand below — this test checks the arithmetic
  // wiring (share, fees, IL, net) on the real reserve and the real price move.
  const plan = computePlan(snapshot, { pair: 'SOL/USDC', size: 1000, feeTier: 0.0025, windowDays: 2 });
  const p = plan.pools[0];
  assert.equal(p.excluded, undefined);
  approx(p.window.volume, 88487269 + 94388748, 1e-6);
  approx(p.window.priceRatio, 59.24508386173823 / 86.33794166162596, 1e-12);
  approx(p.share, 1000 / (14346876.1716 + 1000), 1e-12);
  approx(p.feeIncome, p.share * p.window.volume * 0.0025, 1e-9);
  approx(p.ilPct, 2 * Math.sqrt(p.window.priceRatio) / (1 + p.window.priceRatio) - 1, 1e-12);
  approx(p.netVsHold, p.feeIncome - p.ilDollars, 1e-9);
  // Fee sensitivity must bracket the headline: 0.05% is 1/5 of 0.25%, 1% is 4x.
  approx(p.feeSensitivity['0.0005'], p.feeIncome / 5, 1e-9);
  approx(p.feeSensitivity['0.01'], p.feeIncome * 4, 1e-9);
  assert.equal(plan.best.dex, 'orca');
});

test('an API-supplied fee tier wins over the user assumption (percent units)', () => {
  // Raydium CLMM SOL/USDT carries fee_tier 0.01 (i.e. 0.01%) from the API.
  const snapshot = {
    generated_at: '2026-12-08T09:30:00.000Z',
    data_as_of: '2026-12-08T09:30:00.000Z',
    pairs: [{
      pair: 'SOL/USDT',
      price_source_dex: 'raydium-clmm',
      price_ohlcv_daily: [[Date.UTC(2026, 11, 7) / 1000, 60, 61, 59, 60, 2000000]],
      pools: [{
        dex: 'raydium-clmm', address: 'x', name: 'SOL / USDT 0.01%',
        reserve_usd: 500000, h24_volume_usd: 1000000, pool_created_at: '2026-11-30T00:00:00Z',
        fee_tier: 0.01,
        ohlcv_daily: [[Date.UTC(2026, 11, 7) / 1000, 60, 61, 59, 60, 2000000]],
      }],
    }],
  };
  const plan = computePlan(snapshot, { pair: 'SOL/USDT', size: 1000, feeTier: 0.0025, windowDays: 1 });
  const p = plan.pools[0];
  assert.equal(p.feeTierSource, 'api');
  approx(p.feeTier, 0.0001); // 0.01% as a fraction
  approx(p.feeIncome, (1000 / 501000) * 2000000 * 0.0001, 1e-9);
  assert.equal(plan.best.dex, 'raydium-clmm');
});

test('orientation trap: a reversed pool (flat ~$1 price series) still gets the pair IL', () => {
  // The Orca "USDT / SOL" pool's own OHLCV tracks USDT at ~$1 — flat. If the
  // planner used it, IL would be ~0%. The pair price series (SOL $86.72 ->
  // $59.25) must drive IL instead.
  const flat = [[Date.UTC(2026, 10, 9) / 1000, 1.001, 1.02, 0.99, 1.001, 100000], [Date.UTC(2026, 11, 7) / 1000, 1.000, 1.01, 0.99, 0.999, 90000]];
  const pairRows = [[Date.UTC(2026, 10, 9) / 1000, 86.3379, 88.4186, 84.3672, 86.7208, 88487269], [Date.UTC(2026, 11, 7) / 1000, 61.2261, 62.9855, 58.8538, 59.2451, 94388748]];
  const snapshot = {
    generated_at: '2026-12-08T09:30:00.000Z',
    data_as_of: '2026-12-08T09:30:00.000Z',
    pairs: [{
      pair: 'SOL/USDT',
      price_source_dex: 'raydium-clmm',
      price_ohlcv_daily: pairRows,
      pools: [{
        dex: 'orca', address: 'z', name: 'USDT / SOL',
        reserve_usd: 290000, h24_volume_usd: 150000, pool_created_at: '2026-05-01T00:00:00Z',
        fee_tier: null, ohlcv_daily: flat,
      }],
    }],
  };
  const plan = computePlan(snapshot, { pair: 'SOL/USDT', size: 1000, feeTier: 0.0025, windowDays: 2 });
  const p = plan.pools[0];
  assert.equal(p.excluded, undefined);
  const r = 59.2451 / 86.3379;
  approx(p.window.priceRatio, r, 1e-9);
  assert.ok(p.ilPct < -0.01, `IL should be the pair's ~-1.7%, got ${p.ilPct}`);
  assert.ok(p.ilDollars > 10, `IL$ should be ~$14.73, got ${p.ilDollars}`);
});

test('a pool missing volume history is excluded, not estimated', () => {
  const snapshot = {
    generated_at: '2026-12-08T09:30:00.000Z',
    data_as_of: '2026-12-08T09:30:00.000Z',
    pairs: [{
      pair: 'SOL/USDC',
      price_source_dex: 'raydium',
      price_ohlcv_daily: [[Date.UTC(2026, 11, 7) / 1000, 60, 61, 59, 60, 1000]],
      pools: [
        { dex: 'orca', address: 'a', name: 'SOL / USDC', reserve_usd: 1000000, h24_volume_usd: 1000, pool_created_at: '2026-05-01T00:00:00Z', fee_tier: null, ohlcv_daily: [] },
        { dex: 'raydium', address: 'b', name: 'SOL / USDC', reserve_usd: 1000000, h24_volume_usd: 1000, pool_created_at: '2026-05-01T00:00:00Z', fee_tier: null, ohlcv_daily: [[Date.UTC(2026, 11, 7) / 1000, 60, 61, 59, 60, 1000]] },
      ],
    }],
  };
  const plan = computePlan(snapshot, { pair: 'SOL/USDC', size: 1000, windowDays: 1 });
  assert.match(plan.pools[0].excluded, /not enough complete daily rows/);
  assert.equal(plan.pools[1].excluded, undefined);
  assert.equal(plan.ranked.length, 1);
});
