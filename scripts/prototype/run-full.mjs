// Проверка режима full (проход до начала истории кошелька): realized должен совпасть с эталоном.
import { readFileSync } from "node:fs";
import { makeClient } from "../../src/resolver.mjs";
import { position } from "../../src/position.mjs";
import { ethUsdCoinbase } from "../../src/price.mjs";
import { fileURLToPath } from "node:url";
const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const pool = { manager: "0x8366a39cc670b4001a1121b8f6a443a643e40951", poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f" };
const want = ["0xa51be41b", "0x0cf6a433", "0xfae13d95", "0xcf0ef607", "0xf16156e6", "0x404804fd", "0x2fa8f11f"];
const ref = readFileSync(new URL("../../fixtures/ref-sample-raw.csv", import.meta.url), "utf8").trim().split("\n")
  .map((l) => l.split(",")).filter((a) => want.some((w) => a[0].startsWith(w)));
const series = await ethUsdCoinbase(Date.parse("2026-10-04"), Date.parse("2026-11-25"), fileURLToPath(new URL("../../fixtures/eth-usd-coinbase.json", import.meta.url)));
const c = makeClient("robinhood");
const cache = new Map();
for (const a of ref) {
  const p = await position(c, { chain: "robinhood", token: TOKEN, wallet: a[0], minBlock: 80_000_000, pool, series, cache, full: true });
  console.log(a[0].slice(0, 10), "ref_real", (+a[5]).toFixed(2), "my_real_full", p.realized_usd.toFixed(2), "unk", p.realized_unknown_tokens.toFixed(0), "txs", p.txs, "status", p.status);
}
