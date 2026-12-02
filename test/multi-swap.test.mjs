// Покупка и продажа в одной транзакции (роутер свёл двух трейдеров): покупатель получает цену своей покупки, продавец — своей продажи. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { applyTx, newState } from "../src/stream.mjs";

const S = "0xseller", D = "0xbuyer";

test("транзакция с покупкой и продажей: получатель покупает по своей цене, а не получает «перевод без цены»", async () => {
  const st = newState();
  // S раньше купил 100 по 1 $, потом в одной транзакции продал 60 по 3 $, а D купил 50 по 2,5 $
  await applyTx(st, { nets: new Map([[S, 100]]), ms: 1_000, side: "buy", px: 1 });
  await applyTx(st, { nets: new Map([[S, -60], [D, 50]]), ms: 2_000, side: "both", px: 2.75, buyPx: 2.5, sellPx: 3 });
  const s = st.stacks.get(S), d = st.stacks.get(D);
  assert.equal(s.realized, 60 * (3 - 1), "продажа S по цене своей сделки: 60 × (3 − 1)");
  assert.deepEqual(s.trades.at(-1).slice(1, 4), [2, 60, 3], "у продавца операция 2 (продажа) по цене продажи");
  assert.deepEqual(d.trades.at(-1).slice(1, 4), [1, 50, 2.5], "у покупателя операция 1 (покупка) по цене покупки, не код 3");
  assert.equal(d.buys, 1);
  assert.deepEqual(d.lots.map((l) => [l.amt, l.px]), [[50, 2.5]], "лот покупателя с ценой входа");
});

test("прежние правила не тронуты: только продажа — получатель без покупки остаётся без цены", async () => {
  const st = newState();
  await applyTx(st, { nets: new Map([[S, 100]]), ms: 1_000, side: "buy", px: 1 });
  await applyTx(st, { nets: new Map([[S, -60], [D, 55]]), ms: 2_000, side: "sell", px: 3 });
  const d = st.stacks.get(D);
  assert.equal(d.trades.at(-1)[1], 3, "приход без цены, как и раньше");
  assert.equal(d.lots[0].px, null);
  assert.equal(st.stacks.get(S).realized, 120);
});

/* Та же картина, что в реальной транзакции LUMI (Elysium, блок 14759028): два Swap подряд и два Transfer с пулом. Логи собраны вручную. */
const word = (v) => BigInt.asUintN(256, BigInt(v)).toString(16).padStart(64, "0");
const pad = (a) => "0x" + a.slice(2).padStart(64, "0");
const E = 10n ** 18n;
test("applyWindow: два Swap в одной транзакции разбираются порознь, цены не смешиваются", async () => {
  const { applyWindow } = await import("../src/stream.mjs");
  const PM = "0x" + "e2".repeat(20), A = "0x" + "fb".repeat(20), B = "0x" + "d9".repeat(20), TX = "0x" + "11".repeat(32);
  const tr = (from, to, v) => ({ transactionHash: TX, blockNumber: "0x10", topics: ["0xddf", pad(from), pad(to)], data: "0x" + word(BigInt(v) * E) });
  const sw = (eth, tok) => ({ transactionHash: TX, data: "0x" + word(BigInt(Math.round(eth * 1e6)) * (E / 1000000n)) + word(BigInt(tok) * E) });
  const st = newState();
  await applyTx(st, { nets: new Map([[A, 1000]]), ms: 0, side: "buy", px: 1 });
  // A продаёт 500 за 100 ETH (0,2 за токен), B покупает 400 за 76 ETH (0,19 за токен): суммой вышел бы «продажа 100 токенов за 24 ETH»
  await applyWindow(st, { decimals: 18, skip: new Set([PM]) }, () => 5000, () => 2, [tr(A, PM, 500), tr(PM, B, 400)], [sw(100, -500), sw(-76, 400)], [], {});
  const a = st.stacks.get(A), b = st.stacks.get(B);
  assert.ok(Math.abs(a.trades.at(-1)[3] - 0.4) < 1e-9, "продажа A по 0,2 ETH × курс 2");
  assert.equal(b.trades.at(-1)[1], 1, "B купил, а не получил перевод");
  assert.ok(Math.abs(b.trades.at(-1)[3] - 0.38) < 1e-9, "покупка B по 0,19 ETH × курс 2");
  assert.ok(Math.abs(b.lots[0].px - 0.38) < 1e-9);
});
