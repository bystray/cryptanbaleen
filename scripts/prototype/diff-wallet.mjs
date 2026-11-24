// Построчная сверка кошелька: цена эталона против цены резолвера, LIFO-результат на обоих наборах цен.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient } from "../../src/resolver.mjs";
import { swapFromReceipt, ethUsdCoinbase, rateAt } from "../../src/price.mjs";
const file = process.argv[2];
const pool = { manager: "0x8366a39cc670b4001a1121b8f6a443a643e40951", poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f" };
const series = await ethUsdCoinbase(Date.parse("2026-10-04"), Date.parse("2026-11-25"), fileURLToPath(new URL("../../fixtures/eth-usd-coinbase.json", import.meta.url)));
const rows = readFileSync(file, "utf8").trim().split("\n").map((l) => { const [tx, t, kind, tok, pq, pu] = l.split(","); return { tx, t: +t, kind, tok: +tok, pq: +pq, pu: +pu }; });
const c = makeClient("robinhood");
const lifo = (list) => {
  const lots = []; let real = 0;
  for (const r of list) {
    if (r.kind === "buy" || r.kind === "in") { if (r.px > 0) lots.push({ a: r.tok, p: r.px }); }
    else { let need = r.tok; while (need > 0.001 && lots.length) { const l = lots[lots.length - 1]; const k = Math.min(need, l.a); if (r.kind === "sell" && r.px > 0) real += k * (r.px - l.p); l.a -= k; need -= k; if (l.a <= 0.001) lots.pop(); } }
  }
  return real;
};
for (const r of rows) {
  r.pxRef = r.pu;
  if (r.pq > 0) {
    const sw = swapFromReceipt(await c.call("eth_getTransactionReceipt", [r.tx]), pool, 18);
    r.pxMine = sw ? sw.quotePerToken * rateAt(series, r.t * 1000) : 0;
    r.rateRef = r.pu / r.pq; r.rateMine = rateAt(series, r.t * 1000);
  } else r.pxMine = 0;
}
for (const r of rows) console.log(new Date(r.t * 1000).toISOString().slice(5, 16), r.kind.padEnd(4), String(Math.round(r.tok)).padStart(8), "ref", (r.pxRef * 1e6).toFixed(2), "mine", (r.pxMine * 1e6).toFixed(2), r.rateRef ? "rate ref/mine " + r.rateRef.toFixed(0) + "/" + r.rateMine.toFixed(0) : "");
console.log("realized: ref prices", lifo(rows.map((r) => ({ ...r, px: r.pxRef }))).toFixed(2), " my prices", lifo(rows.map((r) => ({ ...r, px: r.pxMine }))).toFixed(2));

// Строки без цены в эталоне: что это за транзакции
for (const r of rows.filter((x) => x.pq === 0 && (x.kind === "in" || x.kind === "out"))) {
  const rc = await c.call("eth_getTransactionReceipt", [r.tx]);
  const tr = await c.call("eth_getTransactionByHash", [r.tx]);
  const swaps = rc.logs.filter((l) => l.topics[0].startsWith("0x40e9cecb")).length;
  const tokLogs = rc.logs.filter((l) => l.address.toLowerCase() === "0x47b537f7c2c2183967fe5ba883291b8ada490db6" && l.topics[0].startsWith("0xddf252ad"));
  console.log("без цены", r.kind, Math.round(r.tok), r.tx.slice(0, 12), "tx.from", tr.from.slice(0, 10), "to", tr.to.slice(0, 10), "swaps", swaps,
    "переводов токена", tokLogs.length, tokLogs.slice(0, 3).map((l) => "0x" + l.topics[1].slice(26, 32) + "→0x" + l.topics[2].slice(26, 32)).join(" "));
}
