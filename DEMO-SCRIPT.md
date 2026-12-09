# Demo video script — LP Position Planner (≤ 3 minutes, silent, captioned)

Record a real screen session (terminal + browser), no voice. Captions are
burned in as plain text; keep every caption short and on screen ≥ 3 s. Total
target: **~2:30**.

| Time | What is on screen | Caption |
|---|---|---|
| 0:00–0:15 | Terminal: `node plan.mjs --pair SOL/USDC --size 1000 --window 30d` running, headline visible | "LP Position Planner — fee income vs impermanent loss, from real CoinGecko data." |
| 0:15–0:30 | Same terminal, headline row highlighted | "A $1,000 position, 30 days: Orca SOL/USDC wins — net +$492.37 vs holding." |
| 0:30–0:50 | Terminal: `node plan.mjs --pair SOL/USDT --size 1000 --window 30d` | "Same pair, different pool: the Raydium CLMM pool loses $5.19 — its 0.01% fee tier earns less than the IL costs." |
| 0:50–1:20 | Browser: `http://localhost:3000`, dashboard loads, hero card visible | "The dashboard shows the winner first — then the full comparison." |
| 1:20–1:45 | Scroll to the comparison table; hover the Orca row | "Orca wins on volume: 69% of the pair's volume on a $14.4M reserve." |
| 1:45–2:05 | Switch the pair to SOL/USDT and the window to 7d | "Switch pair or window — the ranking recomputes from the same recorded snapshot." |
| 2:05–2:25 | Scroll to the methodology card | "Every limit is stated: fee tier is an assumption, IL is full-range only, past volume is not a forecast." |
| 2:25–2:30 | Terminal: `node --test`, "9 pass" line | "9 tests pass. Paper only — no wallet, no live trading." |

## Recording notes

- Real-time screen recording (no animated mock-ups): type the commands live,
  let the page load in the browser, scroll at a steady pace.
- Keep the terminal font large enough to read at 720p (≥ 18 pt).
- Do not show the API key or any `.env` file on screen; the demo needs no key.
- The snapshot numbers on screen must match the README (recorded 2026-12-08).
  If the snapshot is re-recorded, re-check the headline before recording.
