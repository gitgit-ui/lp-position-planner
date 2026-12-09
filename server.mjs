// Web UI server — zero dependencies, Node 20+ (node:http only).
//   GET /                  the single-page dashboard
//   GET /api/plan?pair=SOL/USDC&size=1000&window=30d&tier=0.25
//                          the computed plan as JSON (tier is in percent)
//   GET /api/snapshot.json the raw recorded snapshot
//   GET /api/health        { ok, hasSnapshot, pairs, generated_at }
// Run:  node server.mjs            (PORT env or 3000)
// The dashboard works fully offline from data/snapshot.json — no API key needed.
// To re-record the snapshot live: node scripts/record-snapshot.mjs (needs a key).
// HTML and snapshot are read fresh on every request (Atlas lesson: a cached
// copy serves stale pages after an edit).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { computePlan, DEFAULT_FEE_TIER } from './src/plan.mjs';

const PORT = Number(process.env.PORT || 3000);
const root = path.dirname(fileURLToPath(import.meta.url));

// Error strings from the filesystem carry the repo's absolute path — strip
// it so API responses never leak where the server lives (audit, 2026-12-09).
const safeErr = (m) => String(m ?? '').replaceAll(root, '.');

async function loadSnapshot() {
  try {
    const text = await readFile(path.join(root, 'data', 'snapshot.json'), 'utf8');
    return { snapshot: JSON.parse(text), error: null };
  } catch (e) {
    return { snapshot: null, error: safeErr(e.message) };
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/') {
      const html = await readFile(path.join(root, 'public', 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (url.pathname === '/api/health') {
      const { snapshot, error } = await loadSnapshot();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: Boolean(snapshot),
        hasSnapshot: Boolean(snapshot),
        pairs: snapshot ? snapshot.pairs.map((p) => p.pair) : [],
        generated_at: snapshot ? snapshot.generated_at : null,
        error,
      }));
      return;
    }
    const { snapshot, error } = await loadSnapshot();
    if (!snapshot) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `No snapshot yet: ${error}. Run: node scripts/record-snapshot.mjs (needs COINGECKO_API_KEY).` }));
      return;
    }
    if (url.pathname === '/api/plan') {
      const pair = url.searchParams.get('pair') || 'SOL/USDC';
      const size = Number(url.searchParams.get('size') || '1000');
      const windowArg = url.searchParams.get('window') || '30d';
      // An unsupported window used to fall through silently to 30d — reject
      // it instead so a bad caller never gets numbers for a window it did
      // not ask for (found in audit, 2026-12-09).
      const windowDays = windowArg === '7d' ? 7 : windowArg === '30d' ? 30 : null;
      if (windowDays === null) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `window must be 7d or 30d (got ${windowArg})` }));
        return;
      }
      const tierPct = Number(url.searchParams.get('tier') || String(DEFAULT_FEE_TIER * 100));
      const plan = computePlan(snapshot, { pair, size, feeTier: tierPct / 100, windowDays });
      if (plan.error) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: plan.error }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(plan, null, 2));
      return;
    }
    if (url.pathname === '/api/snapshot.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(snapshot, null, 2));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: safeErr(e.message) }));
  }
});

const { snapshot } = await loadSnapshot();
server.listen(PORT, () => {
  console.log(`LP Position Planner running at http://localhost:${PORT}`);
  console.log(snapshot ? `Snapshot: ${snapshot.pairs.map((p) => `${p.pair} (${p.pools.length} pools)`).join(', ')}, recorded ${snapshot.generated_at}` : 'WARNING: no data/snapshot.json yet — run node scripts/record-snapshot.mjs');
});
