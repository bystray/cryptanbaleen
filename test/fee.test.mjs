// Комиссия хука в ценах партий: покупка дороже на 1/(1−f), продажа дешевле в (1−f) раз; рыночная цена и свечи без неё.
import test from "node:test";
import assert from "node:assert/strict";
import { applyWindow, newState } from "../src/stream.mjs";
import { buyPriceWithFee, sellPriceWithFee, feeFromSamples, measureSellFee, measureHookFee, HOOK_FEE } from "../src/fee.mjs";

const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
const word = (v) => BigInt.asUintN(256, BigInt(v)).toString(16).padStart(64, "0");
const pad = (a) => "0x" + a.slice(2).padStart(64, "0");
const E = 10n ** 18n;

test("формулы цены: покупка делится на (1 − f), продажа умножается; без комиссии цена прежняя", () => {
  assert.ok(near(buyPriceWithFee(1, 0.04), 1 / 0.96));
  assert.ok(near(sellPriceWithFee(1, 0.04), 0.96));
  assert.equal(buyPriceWithFee(2, 0), 2);
  assert.equal(sellPriceWithFee(2, 0), 2);
});

test("ставка по замерам: медиана; мало замеров или разброс — ставка неизвестна", () => {
  assert.deepEqual(feeFromSamples([0.025, 0.025, 0.0251, 0.025, 0.025]), { rate: 0.025, n: 5 });
  assert.deepEqual(feeFromSamples([0.028, 0.028, 0.028, 0.028, 0.0882, 0.028]), { rate: 0.028, n: 6 }, "одиночный выброс не мешает");
  assert.equal(feeFromSamples([0.025, 0.025]), null, "меньше пяти замеров");
  assert.equal(feeFromSamples([0.01, 0.05, 0.02, 0.08, 0.03, 0.06]), null, "нет общей ставки");
});

const PM = "0x" + "e2".repeat(20), A = "0x" + "fb".repeat(20), B = "0x" + "d9".repeat(20);
const tr = (tx, from, to, v) => ({ transactionHash: tx, blockNumber: "0x10", topics: ["0xddf", pad(from), pad(to)], data: "0x" + word(BigInt(v) * E) });
const sw = (tx, ethE6, tok) => ({ transactionHash: tx, data: "0x" + word(BigInt(ethE6) * (E / 1000000n)) + word(BigInt(tok) * E) });

test("applyWindow: покупка и продажа идут с комиссией, свеча и последняя цена — по рынку", async () => {
  const st = newState(), cfg = { decimals: 18, skip: new Set([PM]), fee: 0.04 };
  const T1 = "0x" + "11".repeat(32), T2 = "0x" + "22".repeat(32);
  // покупка: пул отдал 100 токенов за 10 ETH (0,1 за токен), курс 2 $; продажа: пул принял 100 токенов за 9 ETH (0,09)
  await applyWindow(st, cfg, () => 5000, () => 2, [tr(T1, PM, A, 100)], [sw(T1, -10_000_000, 100)], [], {});
  assert.ok(near(st.stacks.get(A).lots[0].px, 0.2 / 0.96), "цена входа 0,2 $ ÷ 0,96");
  assert.ok(near(st.last.px, 0.2), "последняя цена рыночная");
  await applyWindow(st, cfg, () => 6000, () => 2, [tr(T2, A, PM, 100)], [sw(T2, 9_000_000, -100)], [], {});
  const a = st.stacks.get(A);
  assert.ok(near(a.realized, 100 * (0.18 * 0.96 - 0.2 / 0.96), 1e-6), "результат продажи: выход ×0,96 против входа ÷0,96");
});

test("applyWindow без ставки считает как раньше", async () => {
  const st = newState(), cfg = { decimals: 18, skip: new Set([PM]) };
  const T1 = "0x" + "11".repeat(32);
  await applyWindow(st, cfg, () => 5000, () => 2, [tr(T1, PM, B, 100)], [sw(T1, -10_000_000, 100)], [], {});
  assert.ok(near(st.stacks.get(B).lots[0].px, 0.2));
});

test("замер продаж: ставка из события Swap и выпуска обёрнутого ETH, чужие транзакции пропускаются", async () => {
  const t = { address: "0x" + "aa".repeat(20), manager: PM, poolId: "0x" + "bb".repeat(32), startBlock: 0, decimals: 18 };
  const ZERO = "0x" + "0".repeat(64), TR = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const swaps = [];
  for (let i = 0; i < 40; i++) swaps.push({ transactionHash: "0x" + String(i).padStart(64, "0"), data: "0x" + word(10n * E) + word(-1000n * E) });
  const c = { async call(m, p) {
    if (m === "eth_getLogs") return swaps.slice(0, 6);
    if (m === "eth_getTransactionReceipt") return { logs: [{ address: "0x" + "cc".repeat(20), topics: [TR, ZERO, pad(A)], data: "0x" + word(9_750_000n * (E / 1000000n)) }] };
    throw new Error(m);
  } };
  const m = await measureSellFee(c, t, { head: 1_000_000 });
  assert.deepEqual(m, { rate: 0.025, n: 21 });
  assert.equal(await measureSellFee(c, { ...t, poolId: null }, { head: 1_000_000 }), null, "без пула мерить нечего");
});

test("resolveFee: явная ставка, сохранённый замер, другая сеть — ноль, неудачный замер не повторяется раньше срока", async () => {
  const { resolveFee } = await import("../src/service.mjs");
  const { openStore } = await import("../src/store.mjs");
  const store = openStore(":memory:");
  const t = { key: "x", address: "0x" + "aa".repeat(20), poolId: "0x" + "bb".repeat(32), manager: PM, startBlock: 0 };
  let calls = 0;
  const c = { async call() { calls++; throw new Error("rpc down"); } };
  assert.equal(await resolveFee({ ...t, fee: 0.03 }, store, c, { head: 100, chain: "robinhood" }), 0.03, "явная ставка");
  assert.equal(await resolveFee(t, store, c, { head: 100, chain: "solana" }), 0, "сеть без замера");
  assert.equal(calls, 0);
  assert.equal(await resolveFee(t, store, c, { head: 1_000_000, chain: "robinhood" }), 0, "замер не вышел");
  const first = calls;
  assert.ok(first > 0);
  assert.equal(await resolveFee(t, store, c, { head: 1_000_000, chain: "robinhood" }), 0);
  assert.equal(calls, first, "повторного замера до истечения срока нет");
  store.setMeta(t.address, "fee", { rate: 0.0299, n: 20, at: 1 });
  assert.equal(await resolveFee(t, store, c, { head: 1_000_000, chain: "robinhood" }), 0.0299, "сохранённый замер");
});

test("замер по событиям хука (Elysium): покупки дают ставку, продажи и ставка запуска не мешают", async () => {
  const t = { address: "0x" + "aa".repeat(20), launchHook: "0x" + "6b".repeat(20), poolId: "0x" + "bb".repeat(32), startBlock: 0 };
  const ev = (buy, paid, fee) => ({ data: "0x" + word(buy) + word(-BigInt(paid) * (E / 1000n)) + word(BigInt(fee) * (E / 1000n)) + word(0) });
  const asked = [];
  const c = { async call(m, [q]) {
    assert.equal(m, "eth_getLogs");
    asked.push(q);
    if (Number(q.toBlock) - Number(q.fromBlock) > 5_000 && Number(q.fromBlock) === 0) throw new Error("logs count limit exceeded");
    const buy = Number(q.fromBlock) === 0 ? ev(1, 1000, 30) : ev(1, 1000, 25);
    return [ev(0, 1000, 99), ...Array(9).fill(buy)];
  } };
  assert.deepEqual(await measureHookFee(c, t, { head: 1_000_000 }), { rate: 0.025, n: 65 });
  assert.equal(asked[0].address, t.launchHook);
  assert.deepEqual(asked[0].topics, [HOOK_FEE, t.poolId]);
});
