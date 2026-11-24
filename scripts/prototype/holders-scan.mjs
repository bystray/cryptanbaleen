// Список держателей потоковым проходом по Transfer токена: журнал не хранится, остаются только балансы.
// Источник — публичный RPC (адаптивное окно). Сверка с token_balances родителя.
import { readFileSync } from "node:fs";
import { makeClient } from "../../src/resolver.mjs";
const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const c = makeClient("robinhood");
const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
const bal = new Map();
const add = (a, v) => bal.set(a, (bal.get(a) || 0) + v);
let from = 80_000_000, span = 2_000_000, logs = 0, windows = 0, splits = 0;
const t0 = Date.now();
while (from <= head) {
  const to = Math.min(head, from + span - 1);
  let res;
  try {
    res = await c.call("eth_getLogs", [{ address: TOKEN, fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16), topics: [TRANSFER] }], 6);
  } catch (e) {
    if (e.rpc && span > 1000) { span = Math.floor(span / 2); splits++; continue; }
    throw e;
  }
  if (res.length >= 10000 && span > 1000) { span = Math.floor(span / 2); splits++; continue; }
  windows++; logs += res.length;
  for (const l of res) {
    const v = Number(BigInt(l.data)) / 1e18;
    add("0x" + l.topics[1].slice(26), -v);
    add("0x" + l.topics[2].slice(26), v);
  }
  from = to + 1;
  if (res.length < 3000) span = Math.min(10_000_000, span * 2);
}
const ms = Date.now() - t0;
const ZERO = "0x0000000000000000000000000000000000000000";
const holders = [...bal.entries()].filter(([a, v]) => a !== ZERO && v > 0.001).sort((x, y) => y[1] - x[1]);
const ref = new Map(readFileSync(new URL("../../fixtures/ref-balances-50.csv", import.meta.url), "utf8").trim().split("\n").map((l) => { const [a, b] = l.split(","); return [a.toLowerCase(), +b]; }));
const mine = new Map(holders);
let inRef = 0, bad = 0, maxd = 0;
for (const [a, v] of ref) { if (mine.has(a)) { inRef++; const d = Math.abs(mine.get(a) / v - 1); maxd = Math.max(maxd, d); if (d > 0.001) bad++; } }
console.log(JSON.stringify({ seconds: +(ms / 1000).toFixed(1), rpc_calls: c.stats.calls, windows, splits, logs, holders: holders.length, ref_holders: ref.size, ref_found: inRef, balance_diff_gt_0_1pct: bad, max_rel_diff: +maxd.toExponential(2), extra_in_mine: holders.filter(([a]) => !ref.has(a)).length }));

// Кого нет в моём списке: что говорит balanceOf на цепи
import { balanceOf } from "../../src/resolver.mjs";
const missing = [...ref.entries()].filter(([a]) => !mine.has(a));
console.log("нет в списке из логов:", missing.length, "из них в топ-100 эталона:", missing.filter(([a]) => [...ref.keys()].indexOf(a) < 100).length);
let onchainPos = 0, checked = 0;
for (const [a, v] of missing.slice(0, 25)) {
  const b = await balanceOf(c, TOKEN, a, 18);
  checked++; if (b > 0.001) onchainPos++;
  if (checked <= 6) console.log(a.slice(0, 10), "ref", Math.round(v), "chain", Math.round(b), "logs-sum", Math.round(bal.get(a) || 0));
}
console.log({ checked, onchain_positive: onchainPos });
const bigDiff = [...ref.entries()].filter(([a, v]) => mine.has(a) && Math.abs(mine.get(a) / v - 1) > 0.001).slice(0, 5);
for (const [a, v] of bigDiff) console.log("diff", a.slice(0, 10), "ref", Math.round(v), "logs", Math.round(mine.get(a)), "chain", Math.round(await balanceOf(c, TOKEN, a, 18)));
