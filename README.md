# LP Position Planner — fee income vs impermanent loss, from CoinGecko data

For Raydium, Orca and Meteora pools: estimate fee income against impermanent
loss (IL) from real volume and price history, and compare pools for the same
pair. Paper only — no wallet, no live trading, no profit promised.

**Headline (recorded 2026-12-08, data as of 2026-12-08):** on a $1,000 position
over 30 days, the **Orca SOL/USDC pool wins — net +$492.37 vs holding**
(fee income $510.00 at the assumed 0.25% tier, IL $17.63). SOL fell
$89.81 → $59.25 in the window (ratio 0.6597, max drawdown 34.80%), so the
position itself is worth $812.21 — the fees are what keep it ahead of holding.

## Quick start

```bash
# CLI — print the plan
node plan.mjs --pair SOL/USDC --size 1000 --window 30d
# or: node plan.mjs --json

# Web UI — single page: best pool first, then the comparison table, then risk
# and methodology. Pair, size, window (7d/30d) and fee tier are controls.
node server.mjs
# or: PORT=8080 node server.mjs
# open http://localhost:3000
```

No install step, no build step, no API key needed to run either — both read the
recorded snapshot in `data/snapshot.json`. Node 20+, zero dependencies.

## Screenshots

![Dashboard top](screenshots/planner-top.png)
![Dashboard full](screenshots/planner-full.png)
![Dashboard on mobile](screenshots/planner-mobile.png)

## What the plan found (recorded 2026-12-08, data as of 2026-12-08)

Position $1,000, fee tier 0.25% (assumption — see below). Net = fee income − IL,
both vs simply holding the starting 50/50 split.

### SOL/USDC, 30d (price $89.81 → $59.25, ratio 0.6597, max drawdown 34.80%)

| Pool | Fee income | IL | Net vs hold | Share of pair volume |
|---|---|---|---|---|
| **Orca** | $510.00 | $17.63 | **+$492.37** | 69.1% |
| Meteora | $392.92 | $17.63 | +$375.29 | 13.4% |
| Raydium CLMM | $313.06 | $17.63 | +$295.43 | 15.1% |
| Raydium (v2 AMM) | $26.78 | $17.63 | +$9.14 | 2.4% |

### SOL/USDC, 7d (price $72.62 → $59.25, ratio 0.8159, max drawdown 22.06%)

Orca wins again: fees $161.22, IL $4.68, **net +$156.54**. Meteora +$108.67,
Raydium CLMM +$89.65, Raydium v2 +$3.58.

### SOL/USDT, 30d — the small-pool contrast

Orca wins at **+$20.85** (fees $38.48, IL $17.63); Raydium +$10.76; Raydium
CLMM **−$5.19** — its 0.01% API fee tier earns only $12.44 against the same
$17.63 IL, so it loses. The two Meteora pools are excluded from the 30d ranking:
they are 8 days old and have only 8 daily rows. In the 7d window they rank —
Meteora DAMM v2 (listed as `meteora-dlmm-pro`) wins at **+$85.01**.

### Why Orca wins

Not the highest fee tier — the tier is the same assumption everywhere. Orca wins
on volume: it takes 69% of the pair's volume on a $14.4M reserve, so a $1,000
position earns the biggest slice of the fees. Raydium v2 has a big reserve
($9.7M) but only 2.4% of the volume, so its fee income is $26.78 and it barely
breaks even. The ranking flips with the tier: at 0.05% Orca's 30d fees fall to
$102, at 1% they rise to $2,040 — the dashboard shows the sensitivity next to
every headline number, because the tier is an assumption, not data.

## How the plan works

- **Discovery.** Token-pools for BOTH mints (pages 1–3 each) — one side's list
  alone is not enough (SOL's top-60 pools contain no SOL/USDT pool; USDT's page 1
  has all five). Keep pools whose two tokens are exactly the pair, group by dex,
  take the top pool per dex by h24 volume.
- **Fee income** = your share of the pool × past volume × fee tier. Share =
  size ÷ (current reserve + size). Volume is the sum of daily OHLCV volumes over
  the last N *complete* UTC days (today's partial day is dropped).
- **Impermanent loss** is for a **full-range** position, from the pair's actual
  price move: IL% = 2√r ÷ (1+r) − 1, r = close ÷ open over the window;
  IL$ = hold value × |IL%|, hold value = size × (1+r) ÷ 2.
- **Max drawdown** is the largest peak-to-trough fall of the pair's daily closes
  in the window.
- **Exclusion, not estimation.** A pool with too few daily rows for the window, or
  no reserve, is listed as excluded with the reason — its numbers are never guessed.

## How CoinGecko API is used

CoinGecko is the core data source. **Host selection:** with a key the client uses
`pro-api.coingecko.com/api/v3` (the hackathon Analyst key is a Pro key); without
a key it uses `api.coingecko.com/api/v3`. If a key is rejected on one host
(400/10010 or 401), the client retries once on the other host.

| Endpoint | Feeds |
|---|---|
| `GET /ping` | Live CoinGecko check |
| `GET /onchain/networks/solana/tokens/{mint}/pools?page=N` | Pool discovery — pools for a token, largest reserve first |
| `GET /onchain/search/pools?query={pair}` | Fallback discovery (used during the probe) |
| `GET /onchain/pools/megafilter?networks=solana&dexes=...&sort=h24_volume_usd_desc` | Top pools by volume per dex (used during the probe) |
| `GET /onchain/networks/solana/pools/{address}` | Single-pool record (confirms the fee-tier field) |
| GeckoTerminal `GET /networks/solana/pools/{address}` | Single-pool record, keyless — includes `pool_fee_percentage` |
| GeckoTerminal `GET /networks/solana/pools/{address}/ohlcv/day?aggregate=1&limit=60` | Daily price + volume history — the window volume and the price move (keyless; rows exist only on traded days) |

The probe that established all of this — including what the API *cannot* tell us —
is in `docs/API-PROBE.md`, with the raw probe responses under `data/raw/`.

## How Solana is used

- **All data is Solana onchain data:** every pool and OHLCV row is a Solana DEX
  pool, keyed by Solana mint and pool addresses. The study covers Solana pools
  specifically — no other chain is included.
- **Solana addresses are the identifiers:** pools are deduplicated by pool address,
  pairs by token mints; the dashboard shows each pool's address so a judge can
  re-fetch it.
- No wallet, no signing, no transactions — read-only public data.

## Project structure

```
plan.mjs                  CLI: node plan.mjs [--pair SOL/USDC] [--size 1000] [--window 30d] [--fee-tier 0.25] [--json]
server.mjs                Web UI (node:http): / , /api/plan, /api/snapshot.json, /api/health
src/math.mjs              Fee / IL math (pure functions)
src/plan.mjs              Plan computation from a snapshot (pure)
src/clients.mjs           CoinGecko + GeckoTerminal clients (plain fetch)
src/util.mjs              fetchJSON with timeout + 429 retry, formatting
src/dotenv.mjs            Minimal .env loader (never logs values)
scripts/record-snapshot.mjs   Record data/snapshot.json from live API data
scripts/test-math.mjs         Tests: node --test (9 tests)
scripts/screenshot.mjs        Re-take screenshots with headless Chromium
data/snapshot.json        The recorded snapshot (CLI + dashboard read this)
data/raw/                 Raw API responses (audit trail)
docs/API-PROBE.md         Live probe: what works, what is UNAVAILABLE, design locked in
```

## Re-recording the snapshot

```bash
# needs COINGECKO_API_KEY in .env (Analyst plan) — or --via-helper on the
# build machine, where the key is held by the connector, never in .env
node scripts/record-snapshot.mjs [--via-helper]
```

The snapshot's `data_as_of` is the fetch date; windows are the last N complete UTC
days before it. Re-record if more than a day passes before submitting, so the
judge sees fresh numbers. Never commit `.env` or a real key — only `.env.example`
belongs in the repo.

## Verification (hand-checked, 2026-12-08)

- **Tests:** `node --test` — 9/9 pass. IL matches textbook values (2x move: −5.72%;
  4x move: −20%; no move: 0%). The Orca 30d case is re-derived from the live probe
  numbers, and the orientation-trap regression test proves a reversed pool
  (flat ~$1 series) still gets the pair's real IL.
- **Cross-check:** hourly OHLCV rows for the last 24 h on the Orca SOL/USDC pool
  sum to $79.34M vs the pool's reported h24 volume of $81.18M (2% gap = the partial
  current hour + fetch timing).
- **CLI vs dashboard:** `node plan.mjs` and `/api/plan` return the same headline
  (Orca SOL/USDC 30d net +$492.37 on $1,000 at 0.25%).

## Limitations (stated honestly)

- **Fee tier is mostly unavailable.** `pool_fee_percentage` is null for 8 of the 9
  pools recorded; only the Raydium CLMM SOL/USDT pool carries 0.01%. Where the API
  supplies a tier it is used and labelled "from API"; otherwise the tier is a
  user-set assumption (default 0.25%), with a sensitivity table at 0.05% / 0.25% /
  1% next to every headline. Pool names sometimes carry a fee-like suffix and
  sometimes do not — names are never parsed for tiers.
- **Historical reserve is unavailable.** The position share uses the current reserve,
  not a window average.
- **IL is full-range only.** Concentrated-liquidity IL depends on the position's
  price range, which the API does not expose; it is not modelled.
- **Fee income is an estimate from past volume.** Past volume does not predict
  future volume, and the price move is history, not a forecast.
- **Pool age for flagship pools** is a 2026-05-01 index-backfill stamp, not a real
  creation time; it is shown with that caveat and used in no calculation.
- **No profit is promised.** The tool plans a paper position; it does not trade,
  hold, or manage anything.
