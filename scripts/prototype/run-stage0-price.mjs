// Этап 0, часть 2: цена. Сверка cost_usd, entry_usd, realized_usd с wallet_lifo_now для OffRouter (id 50).
import { readFileSync, writeFileSync } from "node:fs";
import { makeClient } from "../../src/resolver.mjs";
import { position } from "../../src/position.mjs";
import { ethUsdCoinbase } from "../../src/price.mjs";

const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const pool = {
  manager: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
  poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f",
};
const MIN_BLOCK = 80_000_000;
const ref = readFileSync(new URL("../../fixtures/ref-sample-raw.csv", import.meta.url), "utf8")
  .trim().split("\n").map((l) => {
    const [address, remaining, cost, entry, entry_at, realized] = l.split(",");
    return { address, remaining: +remaining, cost: +cost, entry: +entry, entry_at: new Date(entry_at), realized: +realized };
  });

const series = await ethUsdCoinbase(Date.parse("2026-10-04"), Date.parse("2026-11-25"), new URL("../../fixtures/eth-usd-coinbase.json", import.meta.url).pathname.replace(/^\/(\w:)/, "$1"));
console.log("ETH/USD точек", series.length);

const c = makeClient("robinhood");
const cache = new Map();
const out = [];
for (const r of ref) {
  const t0 = Date.now();
  const p = await position(c, { chain: "robinhood", token: TOKEN, wallet: r.address, minBlock: MIN_BLOCK, pool, series, cache });
  const row = {
    w: r.address.slice(0, 10),
    ref_rem: +r.remaining.toFixed(0), my_rem: +p.remaining.toFixed(0), unpriced: +p.unpriced_amount.toFixed(0),
    ref_entry: +(r.entry * 1e6).toFixed(2), my_entry: p.entry_usd == null ? null : +(p.entry_usd * 1e6).toFixed(2),
    d_entry_pct: p.entry_usd == null ? null : +(((p.entry_usd / r.entry) - 1) * 100).toFixed(2),
    ref_real: +r.realized.toFixed(2), my_real: +p.realized_usd.toFixed(2), real_unk: +p.realized_unknown_tokens.toFixed(0),
    kinds: p.kinds, txs: p.txs, ms: Date.now() - t0,
  };
  out.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync(new URL("../../fixtures/run-stage0-price-coinbase.json", import.meta.url), JSON.stringify(out, null, 1));
console.log("rpc calls", c.stats.calls, "receipts", cache.size);
