// Проверка наследования себестоимости по передачам. Эталон: wallet_lifo_now (OffRouter, id 50).
//   node src/run-inherit.mjs [full] [префикс адреса ...]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient } from "../../src/resolver.mjs";
import { position, makeCtx } from "../../src/position.mjs";
import { ethUsdCoinbase, makeRate } from "../../src/price.mjs";

const args = process.argv.slice(2);
const full = args[0] === "full";
const want = args.filter((a) => a !== "full");
const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const pool = {
  manager: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
  poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f",
};
const ref = readFileSync(new URL("../../fixtures/ref-sample-raw.csv", import.meta.url), "utf8")
  .trim().split("\n").map((l) => {
    const [address, remaining, cost, entry, entry_at, realized] = l.split(",");
    return { address, remaining: +remaining, cost: +cost, entry: +entry, entry_at: new Date(entry_at), realized: +realized };
  }).filter((r) => !want.length || want.some((w) => r.address.startsWith(w)));
const series = await ethUsdCoinbase(Date.parse("2026-10-04"), Date.parse("2026-11-25"), fileURLToPath(new URL("../../fixtures/eth-usd-coinbase.json", import.meta.url)));
const c = makeClient("robinhood");
const rate = process.env.RATE === "candle" ? async (b, ms) => (await import("./price.mjs")).rateAt(series, ms) : makeRate(c, series);
const curve = process.env.CURVE === "off" ? null : { address: "0x9525dcf8f115a4b4c4db99b3b7ceb19172363ad8" };
const cache = new Map();
const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
const rows = [];
for (const r of ref) {
  const callsBefore = c.stats.calls;
  const ctx = makeCtx(c, { chain: "robinhood", token: TOKEN, decimals: 18, minBlock: 80_000_000, pool, series, cache, anchor: head, inheritLog: [], rate, curve });
  const t0 = Date.now();
  const p = await position(ctx, { wallet: r.address, full });
  const row = {
    w: r.address.slice(0, 10),
    rem: [+r.remaining.toFixed(0), +p.remaining.toFixed(0)],
    unpriced: +p.unpriced_amount.toFixed(0),
    entry_e6: [+(r.entry * 1e6).toFixed(2), p.entry_usd == null ? null : +(p.entry_usd * 1e6).toFixed(2)],
    entry_at: [r.entry_at.toISOString().slice(0, 16), p.entry_at ? p.entry_at.toISOString().slice(0, 16) : null],
    real: [+r.realized.toFixed(2), +p.realized_usd.toFixed(2)],
    kinds: p.kinds, curve: ctx.stats.curve || 0, parents: ctx.stats.parents, depth: ctx.stats.maxDepth, busy: ctx.stats.tooBusy, incons: ctx.stats.inconsistent,
    calls: c.stats.calls - callsBefore, s: +((Date.now() - t0) / 1000).toFixed(1),
  };
  row.inherit = ctx.inheritLog;
  rows.push(row);
  console.log(JSON.stringify(row));
}
