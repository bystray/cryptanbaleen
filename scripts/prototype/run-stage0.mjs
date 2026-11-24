// Этап 0, часть 1 (количества): сверка остатка и времени входа с wallet_lifo_now для токена OffRouter (id 50).
import { readFileSync, writeFileSync } from "node:fs";
import { makeClient, resolve } from "../../src/resolver.mjs";

const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const MIN_BLOCK = 80_000_000; // первая сделка в журнале: блок 80 919 926
const ref = readFileSync(new URL("../../fixtures/ref-sample-raw.csv", import.meta.url), "utf8")
  .trim().split("\n").map((l) => {
    const [address, remaining, cost, entry, entry_at, realized] = l.split(",");
    return { address, remaining: +remaining, cost: +cost, entry: +entry, entry_at: new Date(entry_at), realized: +realized };
  });

const c = makeClient("robinhood");
const out = [];
for (const r of ref) {
  const t0 = Date.now();
  const x = await resolve(c, { chain: "robinhood", token: TOKEN, wallet: r.address, minBlock: MIN_BLOCK });
  const oldest = x.lots.length ? x.lots[x.lots.length - 1] : null;
  const oldestAt = oldest ? await c.blockTime(oldest.block) : null;
  const row = {
    wallet: r.address.slice(0, 10),
    ref_rem: r.remaining,
    bal: x.balance,
    lots_amount: x.lots.reduce((s, l) => s + l.amount, 0),
    lots: x.lots.length,
    status: x.status,
    windows: x.windows,
    transfers: x.transfers,
    ms: Date.now() - t0,
    ref_entry_at: r.entry_at.toISOString().slice(0, 19),
    my_entry_at: oldestAt ? oldestAt.toISOString().slice(0, 19) : null,
    d_entry_min: oldestAt ? Math.round((oldestAt - r.entry_at) / 60000) : null,
  };
  out.push({ ...row, lots_detail: x.lots });
  console.log(JSON.stringify(row));
}
writeFileSync(new URL("../../fixtures/run-stage0-qty.json", import.meta.url), JSON.stringify(out, null, 1));
console.log("rpc calls", c.stats.calls);
