import { readFileSync } from "node:fs";
import { makeClient } from "../../src/resolver.mjs";
import { swapFromReceipt } from "../../src/price.mjs";
const pool = { manager: "0x8366a39cc670b4001a1121b8f6a443a643e40951", poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f" };
const rows = readFileSync(new URL("../../fixtures/ref-quote-check.csv", import.meta.url), "utf8").trim().split("\n").map((l) => l.split(","));
const c = makeClient("robinhood");
let n = 0, maxd = 0, bad = 0;
for (const [tx, pq] of rows) {
  const r = await c.call("eth_getTransactionReceipt", [tx]);
  const sw = swapFromReceipt(r, pool, 18);
  if (!sw) { bad++; continue; }
  const d = Math.abs(sw.quotePerToken / +pq - 1);
  maxd = Math.max(maxd, d); n++;
  if (d > 1e-4) console.log("diff", tx.slice(0, 12), sw.quotePerToken, pq);
}
console.log({ n, no_swap: bad, max_rel_diff: maxd });
