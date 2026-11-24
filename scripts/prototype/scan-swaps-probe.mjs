// Сколько стоит прочитать ВСЕ сделки пула токена одним проходом (без чеков): для сравнения с походом по кошелькам.
import { makeClient } from "../../src/resolver.mjs";
import { V4_SWAP, CURVE_BUY, CURVE_SELL } from "../../src/price.mjs";
const c = makeClient("robinhood");
const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
const t0 = Date.now();
async function scan(address, topics, from, to) {
  let lo = from, span = 2_000_000, n = 0;
  while (lo <= to) {
    const hi = Math.min(to, lo + span - 1);
    let r;
    try { r = await c.call("eth_getLogs", [{ address, fromBlock: "0x" + lo.toString(16), toBlock: "0x" + hi.toString(16), topics }], 6); }
    catch (e) { if (e.rpc && span > 1000) { span = Math.floor(span / 2); continue; } throw e; }
    if (r.length >= 10000 && span > 1000) { span = Math.floor(span / 2); continue; }
    n += r.length; lo = hi + 1; if (r.length < 3000) span = Math.min(10_000_000, span * 2);
  }
  return n;
}
const swaps = await scan("0x8366a39cc670b4001a1121b8f6a443a643e40951", [V4_SWAP, "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f"], 80_900_000, head);
const buys = await scan("0x9525dcf8f115a4b4c4db99b3b7ceb19172363ad8", [[CURVE_BUY, CURVE_SELL]], 80_900_000, 81_700_000);
console.log(JSON.stringify({ v4_swaps: swaps, curve_events: buys, rpc_calls: c.stats.calls, sec: +((Date.now() - t0) / 1000).toFixed(1) }));
