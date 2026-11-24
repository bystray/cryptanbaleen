// Сверка с wallet_lifo_now для произвольного токена Robinhood с пулом v4 (котировка ETH).
//   node src/run-token.mjs <id токена> [full]
// Метаданные токена: fixtures/tokens-meta.csv (id,address,decimals,poolId,book_start_block,доп. контракты через |),
// эталон: fixtures/ref-token<id>.csv (address,remaining,cost,entry,entry_at,realized).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient } from "../../src/resolver.mjs";
import { position, makeCtx } from "../../src/position.mjs";
import { ethUsdCoinbase, makeRate } from "../../src/price.mjs";

const id = process.argv[2];
const full = process.argv[3] === "full";
const fx = (f) => new URL("../../fixtures/" + f, import.meta.url);
const meta = readFileSync(fx("tokens-meta.csv"), "utf8").trim().split("\n").map((l) => l.split(",")).find((a) => a[0] === id);
if (!meta) throw new Error("нет метаданных токена " + id);
const [, token, decimals, poolId, startBlock, extra] = meta;
const pool = { manager: "0x8366a39cc670b4001a1121b8f6a443a643e40951", poolId: poolId.toLowerCase() };
const curves = (extra || "").split("|").filter(Boolean);
const ref = readFileSync(fx(`ref-token${id}.csv`), "utf8").trim().split("\n").map((l) => {
  const [address, remaining, cost, entry, entry_at, realized] = l.split(",");
  return { address, remaining: +remaining, cost: +cost, entry: +entry, entry_at: new Date(entry_at), realized: +realized };
});
const series = await ethUsdCoinbase(Date.parse("2026-08-01"), Date.parse("2026-11-25"), fileURLToPath(fx("eth-usd-coinbase.json")));
const c = makeClient("robinhood");
const rate = makeRate(c, series);
const cache = new Map();
const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
const out = [];
for (const r of ref) {
  const callsBefore = c.stats.calls;
  const ctx = makeCtx(c, { chain: "robinhood", token, decimals: +decimals, minBlock: +startBlock - 1000, pool, series, cache, anchor: head, inheritLog: [], rate, curve: curves.length ? { address: curves[0] } : null });
  const t0 = Date.now();
  let p;
  try { p = await position(ctx, { wallet: r.address, full }); } catch (e) { console.log(JSON.stringify({ w: r.address.slice(0, 10), error: String(e.message).slice(0, 80) })); continue; }
  const row = {
    w: r.address.slice(0, 10),
    rem: [+r.remaining.toFixed(0), +p.remaining.toFixed(0)],
    unpriced: +p.unpriced_amount.toFixed(0),
    entry_e6: [+(r.entry * 1e6).toFixed(3), p.entry_usd == null ? null : +(p.entry_usd * 1e6).toFixed(3)],
    entry_at: [r.entry_at.toISOString().slice(0, 16), p.entry_at ? p.entry_at.toISOString().slice(0, 16) : null],
    real: [+r.realized.toFixed(2), +p.realized_usd.toFixed(2)],
    kinds: p.kinds, curve: ctx.stats.curve || 0, parents: ctx.stats.parents, depth: ctx.stats.maxDepth, busy: ctx.stats.tooBusy, incons: ctx.stats.inconsistent,
    status: p.status, calls: c.stats.calls - callsBefore, s: +((Date.now() - t0) / 1000).toFixed(1),
  };
  out.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync(fx(`run-token${id}${full ? "-full" : ""}.json`), JSON.stringify({ rate: rate.stats, rows: out }, null, 1));
console.log("rpc calls", c.stats.calls, "rate", JSON.stringify(rate.stats));
