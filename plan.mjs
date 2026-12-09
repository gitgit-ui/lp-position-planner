// CLI — LP Position Planner.
//   node plan.mjs [--pair SOL/USDC] [--size 1000] [--window 30d] [--fee-tier 0.25] [--json]
// Reads the recorded snapshot (no key, no network). Fee tier is in PERCENT.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computePlan } from './src/plan.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const get = (name, def) => {
  const i = args.findIndex((a) => a === name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const pair = get('--pair', 'SOL/USDC');
const size = Number(get('--size', '1000'));
const windowArg = get('--window', '30d');
// An unsupported window used to fall through silently to 30d — reject it
// instead so a bad caller never gets numbers for a window it did not ask
// for (found in audit, 2026-12-09).
const windowDays = windowArg === '7d' ? 7 : windowArg === '30d' ? 30 : null;
if (windowDays === null) {
  console.error(`error: --window must be 7d or 30d (got ${windowArg})`);
  process.exit(1);
}
const feeTierPct = Number(get('--fee-tier', '0.25'));
const asJson = args.includes('--json');

const snapshot = JSON.parse(await readFile(path.join(root, 'data', 'snapshot.json'), 'utf8'));
const plan = computePlan(snapshot, { pair, size, feeTier: feeTierPct / 100, windowDays });
if (plan.error) {
  console.error(`error: ${plan.error}`);
  process.exit(1);
}

if (asJson) {
  console.log(JSON.stringify(plan, null, 2));
  process.exit(0);
}

const usd = (n) => (n === null || n === undefined ? 'n/a' : n < 0 ? `-$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`);
const pct = (n) => (n === null || n === undefined ? 'n/a' : `${(n * 100).toFixed(2)}%`);

console.log(`LP Position Planner — ${pair}, position ${usd(size)}, ${windowDays}d window`);
console.log(`Data as of ${plan.dataAsOf.slice(0, 10)} · Source: CoinGecko API (recorded snapshot)`);
console.log('');
if (plan.best) {
  const b = plan.best;
  console.log(`HEADLINE: ${b.dex} wins — net ${usd(b.netVsHold)} vs holding over ${windowDays}d`);
  console.log(`  fee income ${usd(b.feeIncome)} (tier ${(b.feeTier * 100).toFixed(2)}%, ${b.feeTierSource}) minus IL ${usd(b.ilDollars)} (${pct(b.ilPct)} vs holding)`);
  console.log(`  position now worth ${usd(b.positionValue)} (was ${usd(size)}); hold value would be ${usd(b.holdValue)}`);
} else {
  console.log('HEADLINE: no pool could be ranked for this window.');
}
console.log('');
console.log('Pool                 Fees      IL        Net vs hold   Max DD    Share of vol');
for (const p of plan.ranked) {
  const name = p.dex.padEnd(18);
  console.log(`${name} ${usd(p.feeIncome).padStart(9)} ${usd(p.ilDollars).padStart(9)} ${usd(p.netVsHold).padStart(12)} ${pct(p.maxDrawdown?.pct).padStart(8)} ${(p.volumeShare != null ? (p.volumeShare * 100).toFixed(1) + '%' : 'n/a').padStart(10)}`);
}
for (const p of plan.pools.filter((x) => x.excluded)) {
  console.log(`${p.dex.padEnd(18)} EXCLUDED: ${p.excluded}`);
}
console.log('');
console.log(`Assumptions: fee tier ${feeTierPct}% is ${plan.pools.some((p) => p.feeTierSource === 'api') ? 'from the API where supplied, otherwise a user-set assumption' : 'a user-set assumption — CoinGecko returns null for the fee tier on most Solana pools'}.`);
console.log('Fee income is estimated from past volume; past volume does not predict future volume.');
console.log('IL is for a full-range position from the actual price move; concentrated-liquidity IL depends on the range and is not modelled.');
console.log('Share uses the current reserve (historical reserve is unavailable from the API).');
console.log('No profit is promised. Paper only — no wallet, no live trading.');
