// Сверка списка держателей эталона (token_balances) со списком по логам на том же блоке (121 488 572).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient } from "../../src/resolver.mjs";
import { scanBalances } from "../../src/holders.mjs";
const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const c = makeClient("robinhood");
const r = await scanBalances(c, { token: TOKEN, from: 80_900_000, to: 121_488_572 });
const ref = new Map(readFileSync(fileURLToPath(new URL("../../fixtures/ref-balances-50.csv", import.meta.url)), "utf8").trim().split("\n").map((l) => { const [a, b] = l.split(","); return [a.toLowerCase(), +b]; }));
const ZERO = "0x0000000000000000000000000000000000000000";
let refOnly = [], both = 0, diff = 0, mineOnly = [];
for (const [a, v] of ref) { const m = r.balances.get(a) || 0; if (m <= 0.001) refOnly.push([a.slice(0, 10), Math.round(v), +m.toFixed(3)]); else { both++; if (Math.abs(m / v - 1) > 1e-4) diff++; } }
for (const [a, m] of r.balances) if (a !== ZERO && m > 0.001 && !ref.has(a)) mineOnly.push([a.slice(0, 10), Math.round(m)]);
console.log(JSON.stringify({ ref_holders: ref.size, both_positive: both, balance_differs: diff, ref_only: refOnly.length, mine_only: mineOnly.length }));
console.log("ref_only sample", JSON.stringify(refOnly.slice(0, 8)), "sum ref_only tokens", Math.round(refOnly.reduce((s, x) => s + x[1], 0)));
console.log("mine_only sample", JSON.stringify(mineOnly.slice(0, 6)));
