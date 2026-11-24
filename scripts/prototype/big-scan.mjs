// Замер: сколько стоит прочитать все Transfer крупного токена публичным RPC (только чтение, без расчёта).
import { readFileSync } from "node:fs";
import { makeClient } from "../../src/resolver.mjs";
import { scanBalances, holdersFrom } from "../../src/holders.mjs";
const id = process.argv[2];
const row = readFileSync(new URL("../../fixtures/big-tokens.csv", import.meta.url), "utf8").trim().split("\n").map((l) => l.split(",")).find((a) => a[0] === id);
const [, sym, token, dec, start] = row;
const c = makeClient("robinhood");
const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
const t0 = Date.now();
let last = Date.now();
const r = await scanBalances(c, { token, decimals: +dec, from: +start - 1000, to: head });
const holders = holdersFrom(r.balances, []);
console.log(JSON.stringify({ token: sym, blocks: head - +start, sec: +((Date.now() - t0) / 1000).toFixed(1), rpc_calls: r.calls, logs: r.logs, holders: holders.length }));
