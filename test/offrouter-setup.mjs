// Параметры OffRouter для тестов: те же, что в config/tokens.json и scripts/prototype/stream-offrouter.mjs.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { linearRate } from "../src/stream.mjs";

const fx = (f) => fileURLToPath(new URL("../fixtures/" + f, import.meta.url));
const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const MGR = "0x8366a39cc670b4001a1121b8f6a443a643e40951";
const CURVE = "0x9525dcf8f115a4b4c4db99b3b7ceb19172363ad8";

export const OFFROUTER = {
  START: 80_900_000,
  HEAD: 121_488_572, // блок, на котором сняты эталоны wallet_lifo_compute
  cfg: {
    token: TOKEN, decimals: 18, manager: MGR, poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f",
    curve: CURVE, curveRange: [80_900_000, 81_700_000], skip: new Set(["0x0000000000000000000000000000000000000000", MGR, CURVE, TOKEN]),
  },
};

/** Курс ETH/USD из записанных часовых свечей Coinbase (fixtures/eth-usd-coinbase.json). */
export function fixtureRate() {
  const j = JSON.parse(readFileSync(fx("eth-usd-coinbase.json"), "utf8"));
  return linearRate(Array.isArray(j) ? j : j.series);
}
