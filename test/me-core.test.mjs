import { test } from "node:test";
import assert from "node:assert/strict";
import { groupWallets, splitPositions } from "../server/public/me-core.js";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), C = "0x" + "c".repeat(40);
const wallets = [{ wallet: A, label: "Main" }, { wallet: B, label: "main " }, { wallet: C, label: "" }];
const row = (wallet, o) => ({ wallet, found: true, remaining: 0, priced: 0, cost: 0, realized: 0, open: null, ...o });
const token = (price, rows, symbol = "T") => ({ symbol, price, supply: 1000, wallets: rows });

test("адреса с одной подписью — один кошелёк, без подписи — сам по себе", () => {
  const g = groupWallets(wallets);
  assert.deepEqual(g.map((x) => [x.name, x.wallets.length]), [["Main", 2], ["0xcccc…cccc", 1]]);
});

test("открытые по стоимости, закрытые отдельно, итоги по разделам", () => {
  const p = splitPositions([
    { key: "small", d: token(1, [row(A, { remaining: 5, priced: 5, cost: 10, open: -5 })]) },
    { key: "gone", d: token(1, [row(A, { realized: 7 })]) },
    { key: "big", d: token(2, [row(A, { remaining: 100, priced: 100, cost: 100, open: 100, realized: 3 }), row(B, { remaining: 50, priced: 50, cost: 200, open: -100 }), row(C, { realized: 4 })]) },
    { key: "none", d: token(1, [{ wallet: A, found: false }]) },
  ], wallets);
  assert.deepEqual(p.open.map((x) => x.key), ["big", "small"]);
  assert.deepEqual(p.closed.map((x) => x.key), ["gone"]);
  assert.equal(p.openPl, -5);
  assert.equal(p.closedPl, 7);
  const [big] = p.open;
  assert.equal(big.value, 300);
  assert.equal(big.entryCap, 2000);
  assert.deepEqual(big.parts.map((x) => [x.name, x.held, x.remaining, x.open, x.realized]), [["Main", true, 150, 0, 3], ["0xcccc…cccc", false, 0, null, 4]]);
});

test("без цены стоимости нет и позиция в конце", () => {
  const p = splitPositions([
    { key: "nopx", d: token(null, [row(A, { remaining: 5 })]) },
    { key: "px", d: token(1, [row(A, { remaining: 1 })]) },
  ], wallets);
  assert.deepEqual(p.open.map((x) => [x.key, x.value]), [["px", 1], ["nopx", null]]);
});
