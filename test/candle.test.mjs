// Кто торговал в свечу. Пример из PACC 30.11: цену обрушил кошелёк, которого нет на Заливе.
import { test } from "node:test";
import assert from "node:assert/strict";
import { candleDeals, actsOf, serviceKind } from "../src/candle.mjs";

const FROM = 900_000, TO = 1_800_000; // интервал [900 с, 1800 с)
const wallet = (name, trades, ntr = trades.length) => ({ wallet: name, trades, ntr });

test("в итоги и список попадают все торговавшие в интервале, крупные сверху", () => {
  const r = candleDeals([
    wallet("buyer", [[1106, 1, 1000, 0.008]]),
    wallet("dumper", [[748, 1, 20_000, 0.0075], [1140, 2, 20_000, 0.0076]]),
    wallet("small", [[761, 1, 200, 0.008], [1159, 2, 200, 0.007]]),
    wallet("mover", [[1200, 3, 500, null], [1201, 4, 500, null]]), // только переводы
    wallet("later", [[1800, 2, 999, 0.007]]), // правая граница не входит
  ], FROM, TO);
  assert.deepEqual(r.wallets.map((w) => w.wallet), ["dumper", "buyer", "small"]);
  assert.deepEqual([r.totals.sell.wallets, r.totals.sell.tokens, r.totals.buy.wallets, r.totals.buy.tokens], [2, 20_200, 1, 1000]);
  assert.ok(Math.abs(r.totals.sell.usd - (152 + 1.4)) < 1e-9);
  assert.equal(r.partial, 0);
});

test("адрес сжигания и контракт площадки не считаются покупателями и продавцами", () => {
  const hook = "0x" + "E".repeat(40), dead = "0x000000000000000000000000000000000000dead";
  const r = candleDeals([
    wallet(dead, [[1000, 1, 9301, 0.0005]]),
    wallet(hook.toLowerCase(), [[1000, 1, 287, 0.0005], [1100, 2, 100, 0.0005]]),
    wallet("human", [[1200, 1, 10, 0.5]]),
  ], FROM, TO, (w) => serviceKind(w, hook));
  assert.deepEqual([r.totals.buy.wallets, r.totals.buy.tokens, r.totals.sell.wallets, r.totals.sell.tokens], [1, 10, 0, 0]);
  assert.deepEqual([r.totals.burn.tokens, r.totals.hook.buy.tokens, r.totals.hook.sell.tokens], [9301, 287, 100]);
  assert.deepEqual(Object.fromEntries(r.wallets.map((w) => [w.wallet, w.service ?? null])), { human: null, [dead]: "burn", [hook.toLowerCase()]: "hook" });
  assert.equal(serviceKind("1nc1nerator11111111111111111111111111111111"), "burn");
  assert.equal(serviceKind(hook.toLowerCase(), undefined), null, "у токена без контракта площадки это обычный адрес");
});

test("считается число сделок: по кошельку и в итогах", () => {
  const r = candleDeals([wallet("a", [[1000, 1, 5, 1], [1100, 1, 5, 1], [1200, 2, 3, 1]]), wallet("b", [[1300, 2, 1, 1]])], FROM, TO);
  const a = r.wallets.find((w) => w.wallet === "a");
  assert.deepEqual([a.buyN, a.sellN], [2, 1]);
  assert.deepEqual([r.totals.buy.n, r.totals.sell.n], [2, 2]);
});

test("обрезанная история отмечается, только если может не хватать сделок этой свечи", () => {
  assert.equal(candleDeals([wallet("a", [[1000, 1, 1, 1]], 500)], FROM, TO).partial, 1);
  assert.equal(candleDeals([wallet("a", [[100, 1, 1, 1], [1000, 1, 1, 1]], 500)], FROM, TO).partial, 0);
});

test("действия берутся все, а не только последнее; переводы не считаются", () => {
  assert.deepEqual(actsOf([[10, 1, 5, 1], [20, 2, 1, 1], [30, 4, 1, null], [40, 2, 3, 1]], 15_000), [[20_000, -1], [40_000, -1]]);
});
