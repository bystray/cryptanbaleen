import test from "node:test";
import assert from "node:assert/strict";
import { findVenues, dealOf, WSOL } from "../src/solana-stream.mjs";

const MINT = "MintMintMintMintMintMintMintMintMintMintMint";
// off-curve адрес кривой (подобран: PDA программы pump.fun для WRAPPED)
const CURVE = "E7QK2GbfMp9vR7xfLMowrvtnCLR1HN24t5NseRByiWXx";
const buyer = (i) => "Buyer" + i;
const rec = (i, tok, sol) => ({ sig: "s" + i, slot: i, t: 1_000_000 + i, signers: [buyer(i)], tok, sol });

test("кривая запуска с нативным SOL становится площадкой, цена по SOL", () => {
  const records = Array.from({ length: 60 }, (_, i) => rec(i, [[CURVE, MINT, -1000], [buyer(i), MINT, 1000]], [[CURVE, 1], [buyer(i), -1.01]]));
  const { venues } = findVenues(records, MINT);
  assert.ok(venues.has(CURVE));
  const { deal } = dealOf(records[0], MINT, venues, (m) => (m === WSOL ? 100 : null), 0);
  assert.equal(deal.side, "buy");
  assert.ok(Math.abs(deal.px - 0.1) < 1e-9); // 1 SOL * $100 / 1000 токенов
});

test("адрес-программа с горстью таких сделок не площадка", () => {
  const records = Array.from({ length: 10 }, (_, i) => rec(i, [[CURVE, MINT, -1000], [buyer(i), MINT, 1000]], [[CURVE, 1]]));
  assert.ok(!findVenues(records, MINT).venues.has(CURVE));
});
