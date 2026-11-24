// Вертикальный срез на OffRouter (id 50): список держателей → позиции всех → запись в хранилище → замер обновления.
//   node src/slice.mjs [N=все] [concurrency=4]
import { statSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient } from "../../src/resolver.mjs";
import { position, makeCtx } from "../../src/position.mjs";
import { ethUsdCoinbase, makeRate } from "../../src/price.mjs";
import { scanBalances, holdersFrom } from "../../src/holders.mjs";
import { openStore } from "../../src/store.mjs";

const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const MGR = "0x8366a39cc670b4001a1121b8f6a443a643e40951";
const CURVE = "0x9525dcf8f115a4b4c4db99b3b7ceb19172363ad8";
const pool = { manager: MGR, poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f" };
const N = +(process.argv[2] || 100000);
const CONC = +(process.argv[3] || 4);
const dbPath = fileURLToPath(new URL("../../fixtures/slice-offrouter.sqlite", import.meta.url));
rmSync(dbPath, { force: true });
const store = openStore(dbPath);
const c = makeClient("robinhood");
const series = await ethUsdCoinbase(Date.parse("2026-08-01"), Date.parse("2026-11-25"), fileURLToPath(new URL("../../fixtures/eth-usd-coinbase.json", import.meta.url)));
const rate = makeRate(c, series);
const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;

// 1. держатели
let t = Date.now();
const scan = await scanBalances(c, { token: TOKEN, from: 80_900_000, to: head });
const all = holdersFrom(scan.balances, [MGR, CURVE, TOKEN]);
const holders = all.slice(0, N);
store.db.exec("begin");
const putBal = store.db.prepare("insert or replace into balance values (?,?,?)");
for (const [a, v] of all) putBal.run(TOKEN, a, v);
store.db.prepare("insert or replace into token_cursor values (?,?,?)").run(TOKEN, head, new Date().toISOString());
store.db.exec("commit");
console.log(JSON.stringify({ step: "holders", sec: +((Date.now() - t) / 1000).toFixed(1), logs: scan.logs, rpc_calls: scan.calls, holders: all.length, taken: holders.length }));

// 2. позиции
const cache = new Map();
const shared = { stateCache: new Map(), balCache: new Map() };
const stat = { done: 0, err: 0, sec: [], calls: [], notComplete: 0, unpriced: 0, parents: 0 };
const c0 = c.stats.calls;
t = Date.now();
let next = 0;
async function worker() {
  while (next < holders.length) {
    const [wallet] = holders[next++];
    const cb = c.stats.calls;
    const t0 = Date.now();
    const ctx = makeCtx(c, { chain: "robinhood", token: TOKEN, decimals: 18, minBlock: 80_000_000, pool, series, cache, anchor: head, rate, curve: { address: CURVE } });
    ctx.stateCache = shared.stateCache;
    ctx.balCache = shared.balCache;
    try {
      const p = await position(ctx, { wallet });
      store.savePosition(TOKEN, p, head);
      stat.done++;
      stat.sec.push((Date.now() - t0) / 1000);
      stat.calls.push(c.stats.calls - cb);
      if (p.status !== "complete") stat.notComplete++;
      if (p.unpriced_amount > 0.001) stat.unpriced++;
      stat.parents += ctx.stats.parents;
    } catch (e) {
      stat.err++;
      console.log("ошибка", wallet.slice(0, 10), String(e.message).slice(0, 80));
    }
    if ((stat.done + stat.err) % 25 === 0) console.log(JSON.stringify({ progress: stat.done + stat.err, of: holders.length, sec: +((Date.now() - t) / 1000).toFixed(0), calls: c.stats.calls - c0 }));
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
const total = (Date.now() - t) / 1000;
const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * p)];
console.log(JSON.stringify({
  step: "positions", concurrency: CONC, wallets: stat.done, errors: stat.err, total_sec: +total.toFixed(0), rpc_calls: c.stats.calls - c0, receipts: cache.size,
  per_wallet_sec: { median: q(stat.sec, 0.5), p90: q(stat.sec, 0.9), max: Math.max(...stat.sec) },
  per_wallet_calls: { median: q(stat.calls, 0.5), p90: q(stat.calls, 0.9), max: Math.max(...stat.calls) },
  not_complete: stat.notComplete, with_unpriced: stat.unpriced, rate: rate.stats,
}));

// 3. обновление: новые переводы после курсора
t = Date.now();
const cu = c.stats.calls;
const head2 = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
const inc = await scanBalances(c, { token: TOKEN, from: head + 1, to: head2, balances: new Map() });
const set = new Set(holders.map(([h]) => h));
const touched = [...inc.balances.keys()].filter((a) => set.has(a));
console.log(JSON.stringify({ step: "refresh", sec: +((Date.now() - t) / 1000).toFixed(1), new_blocks: head2 - head, new_logs: inc.logs, rpc_calls: c.stats.calls - cu, holders_touched: touched.length }));

// 4. размер данных
store.db.close();
console.log(JSON.stringify({ step: "size", sqlite_bytes: statSync(dbPath).size, rows: holders.length }));
