# API Probe — LP Position Planner (Trading track)

Probed live on **2026-12-08 ~09:00–09:30 UTC** with the hackathon Coingecko Analyst key
(via `python3 ~/workspace/custom-connectors/custom.coingecko/bin/cg.py`, Pro host
`pro-api.coingecko.com`) plus keyless GeckoTerminal
(`https://api.geckoterminal.com/api/v2`). Ping answered
`{"gecko_says": "(V3) To the Moon!"}`. No key is stored, pasted, or logged anywhere
in this repo. Raw probe responses are saved under `data/raw/`.

## What works

### 1. Token pools — pool discovery for a pair
`GET /api/v3/onchain/networks/solana/tokens/{mint}/pools?page=1`
- Returns pools for a token (20/page), largest reserve first.
- For SOL (`So111...1112`) page 1 already contains the flagship SOL/USDC pools on all
  four pool types: Orca (`Czfq3xZZ...`, reserve $14.35M, h24 vol $81.18M), Meteora
  (`5rCf1DM8...`, $3.62M, $33.77M), Raydium CLMM (`3ucNos4N...`, $5.08M, $16.66M),
  Raydium v2 AMM (`58oQChx4...`, $9.68M, $2.15M). A second Meteora SOL/USDC pool
  (`BGm1tav5...`, $2.17M, $5.01M) also appears.
- Each pool carries: `address`, `name`, `pool_created_at`, `reserve_in_usd` (current
  liquidity), `volume_usd` (m5/m15/m30/h1/h6/h24), `transactions`, `fdv_usd`,
  `market_cap_usd`, `price_change_percentage`, `base_token_price_usd`,
  `quote_token_price_usd`. Relationships give `base_token`, `quote_token`, `dex`.
- Discovery design: fetch token-pools for BOTH mints (pages 1-3 each) — one side's
  list alone is not enough (SOL's top-60 pools contain no SOL/USDT pool; USDT's
  page 1 has all five). Keep pools whose two tokens are exactly the pair, group by
  dex, take the top pool per dex by h24 volume. Young pools with too few daily rows
  for a window are excluded from that window's ranking, not estimated around
  (the two Meteora SOL/USDT pools have only 8 daily rows, so they drop out of the
  30d ranking and appear only in the 7d one).

### 2. Pool search — alternative discovery
`GET /api/v3/onchain/search/pools?query=SOL%2FUSDC`
- Returns 20 relevant pools, same objects as above, roughly volume-ordered. The
  Orca SOL/USDC pool is row 1. Works as a fallback if token-pools paging misses a
  pool. Note: results include reversed pairs (USDC/SOL) and other DEXes
  (near-intents) — filter client-side by token mints and dex.

### 3. Megafilter — top pools by volume per dex
`GET /api/v3/onchain/pools/megafilter?networks=solana&dexes=orca,raydium-clmm,meteora&sort=h24_volume_usd_desc&page=1&include=base_token,dex`
- Works: row 1 is the Orca SOL/USDC pool ($81.18M h24). Useful for "top pools" lists;
  not needed for pair discovery (token-pools is more direct).

### 4. Single pool — same fields, plus a fee field that is empty for Solana
`GET /api/v3/onchain/networks/solana/pools/{address}` (and the GeckoTerminal
equivalent `GET /api/v2/networks/solana/pools/{address}`, keyless)
- Both return the pool object with one extra field vs the list response:
  `pool_fee_percentage` (and `pool_name`, `locked_liquidity_percentage`, also null).
- **The fee field is `null` for most Solana pools:** all four SOL/USDC pools (Orca,
  Raydium CLMM, Raydium v2, Meteora) and 4 of 5 SOL/USDT pools. The CG single-pool
  response confirms the same (`pool_fee_percentage: null`).
- **One exception found while recording the snapshot:** the Raydium CLMM SOL/USDT
  pool (`3nMFwZXw...`, name "SOL / USDT 0.01%") returns `pool_fee_percentage: 0.01`
  — the value is in percent, matching its name. So the field is populated
  sporadically, not never.
- Control check: the same field **is populated on Ethereum** — Uniswap v3 WETH/USDC
  (`0x88e6a0c2...`) returns `pool_fee_percentage: 0.05`. The field exists; most
  Solana pools simply do not carry a fee tier in CoinGecko data. **Fee tier is
  therefore mostly UNAVAILABLE for Solana — see below.**

### 5. Pool OHLCV history — GeckoTerminal, keyless (the price/volume record)
`GET https://api.geckoterminal.com/api/v2/networks/solana/pools/{address}/ohlcv/day?aggregate=1&limit=30`
`GET .../ohlcv/hour?aggregate=1&limit=720`
- Daily `[timestamp, open, high, low, close, volume_usd]` rows, newest first; hourly
  the same shape. `limit=720` returns a full 30 days of hourly rows (span 29.96 d).
- Only days/hours with trading activity return a row.
- **Cross-check passed:** hourly rows for the last 24 h on the Orca SOL/USDC pool sum
  to $79.34M vs the pool's reported h24 volume of $81.18M (2% gap = the partial
  current hour + fetch timing). Daily rows are consistent too: the Dec 8 row is the
  partial day ($19.77M at ~09:30 UTC), not a full day.
- Live numbers for the Orca SOL/USDC pool (daily rows, Nov 9 – Dec 8):
  30d volume $2.90B, 7d volume $869M; close $86.72 → $60.05 (ratio 0.6925 over 30d,
  0.8278 over 7d); 30d high $88.42, low $52.14. SOL fell hard in this window — the
  IL story is real, not constructed.
  - **Correction (audit, 2026-12-09):** those probe-session figures were computed
    over the probe's day set, not the snapshot's final window. The recorded
    snapshot's 30d window is Nov 8 – Dec 7: open $89.81 → close $59.25,
    ratio 0.6597, high $90.09, low $52.14 — and the README/dashboard figures come
    from that window.

### 6. The orientation trap — OHLCV price is the BASE token's USD price
`GET .../ohlcv/day` for the Orca "USDT / SOL" pool returns prices of ~$1.00, flat
for 60 days (close $1.0010 → $0.9967) — that is USDT's USD price, not the pair's
price move. The pool's base token is USDT, so its OHLCV series tracks the
stablecoin, and IL computed from it would be ~0% (verified: the first CLI run
showed Orca SOL/USDT 30d IL $0 and max drawdown 0.54% — wrong). For SOL/USDC
pools the base token IS SOL, so their series track SOL's fall correctly.
**Design consequence (locked in): the price move is a property of the PAIR, not
the pool.** The snapshot stores one price series per pair, taken from the top
pool whose base token is the pair's base token, and every pool's IL and drawdown
use that series. Per-pool volume still comes from each pool's own OHLCV rows.
Pools are recorded with their base/quote mints so the orientation is auditable.

## What the API cannot tell us (stated as UNAVAILABLE, never filled in)

- **Fee tier for Solana pools.** `pool_fee_percentage` is null for 8 of the 9 pools
  recorded (all SOL/USDC pools; most SOL/USDT pools), while the same field is
  populated for Ethereum Uniswap v3 pools and for one Raydium CLMM SOL/USDT pool
  (0.01%). **Design consequence (locked in):** where the API supplies a tier, the
  planner uses it and labels it "from the API"; where it does not, the tier is a
  user-set assumption (default 0.25%), labelled as such next to the result. Every
  pool also shows a sensitivity table (fee income at 0.05% / 0.25% / 1%), so the
  ranking can be judged at any tier. Pool names sometimes carry a fee-like suffix
  ("SOL / USDT 0.01%") and sometimes do not — names are never parsed for tiers.
- **Historical liquidity / reserve.** No endpoint returns a pool's reserve at a past
  date. The position's pool share is therefore computed from the **current**
  reserve, stated next to the result; the window-average reserve is UNAVAILABLE.
- **Concentrated-liquidity IL.** IL depends on the position's price range for CLMM /
  Whirlpool / DLMM pools, and the API exposes no range. The planner computes IL for
  the **full-range (v2-style) position** from the actual price move and labels it as
  such; range effects are stated as a limitation, not modelled.
- **Pool age for flagship pools.** The big SOL/USDC pools all report
  `pool_created_at` of 2026-05-01T00:00:0X — a uniform index-backfill stamp, not a
  real creation time. Pool age is shown with that caveat; it is not used in any
  calculation.
- **Future volume.** Fee income is an estimate from past volume in the chosen window.
  The page states this next to every fee number.

## Design locked in from this probe

- Default pair SOL/USDC, position $1,000, windows 7d / 30d. Top pool per dex
  (Orca, Meteora, Raydium CLMM, Raydium v2 AMM) by h24 volume; pools missing a needed
  field are excluded from ranking, not estimated around.
- Fee income = position share × window volume × fee tier, with share =
  size / (current reserve + size) and window volume = sum of daily OHLCV volumes in
  the window. Tier: API value when supplied (percent), else the user assumption
  (default 0.25%), labelled per pool + sensitivity table.
- IL from the actual price move: IL% = 2√r/(1+r) − 1 where r = close_end/open_start
  on the PAIR's price series (not each pool's own OHLCV — see the orientation trap
  above); IL$ = hold value × |IL%|; hold value = size × (1+r)/2. Full-range only,
  labelled. Max drawdown likewise from the pair's daily closes.
- Net (vs holding) = fee income − IL$. Position value change from the price move is
  shown separately — IL is a cost vs holding, not the whole price move.
- Risk panel per pool: in-window max drawdown from daily high/low (max high to min
  low after the high is NOT computed — use max peak-to-trough fall from daily closes
  and the high/low range instead; state the method), share of the pair's volume in
  that pool, pool age (with the backfill caveat).
- Snapshot: pools + daily/hourly OHLCV for the default pair, recorded to
  `data/snapshot.json` (+ raw files), so the dashboard and CLI run with no key.
