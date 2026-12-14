// Запись об окне истории Solana: повторный прогон не должен видеть «окно изменилось» и считать всё с начала.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../src/store.mjs";
import { windowMeta, sameWindow } from "../src/solana-service.mjs";

const T = { key: "opeq", address: "Mint1111", symbol: "OPEQ", chain: "solana", decimals: 6, supply: 1000 };

/** Как в расчёте: прочитать записанное, решить, что записать, сохранить. Возвращает, изменилось ли окно. */
function pass(store, { h, asked, slice = 0 }) {
  const prev = store.getMeta(T.address, "window") ?? null;
  const window = windowMeta({ slice, h, asked, prev });
  store.saveState(T, { rows: [], block: 1, links: new Map(), meta: { window } });
  return !sameWindow(prev, window);
}

test("окно: токен моложе окна — полный пересчёт один раз, дальше только новое", () => {
  const store = openStore(":memory:"), asked = { days: 7, since: 1000 };
  pass(store, { h: { uncut: false }, asked }); // первый прогон: окно ещё что-то отрезает
  assert.equal(pass(store, { h: { uncut: true }, asked }), true);
  assert.deepEqual(store.getMeta(T.address, "window"), { days: 7, since: 1000, unused: true });
  assert.equal(pass(store, { h: { uncut: true }, asked: store.getMeta(T.address, "window") }), false);
  store.close();
});

test("окно: убрано из настроек — тоже один пересчёт; без окна ничего не записывается", () => {
  const store = openStore(":memory:");
  assert.equal(pass(store, { h: {}, asked: null }), false);
  assert.equal(store.getMeta(T.address, "window"), null);
  pass(store, { h: { uncut: false }, asked: { days: 3, since: 500 } });
  assert.equal(pass(store, { h: {}, asked: null }), true);
  assert.equal(pass(store, { h: {}, asked: null }), false);
  store.close();
});

test("окно: порядок ключей из базы не считается изменением", () => {
  assert.equal(sameWindow({ since: 1, days: 7 }, { days: 7, since: 1 }), true);
  assert.equal(sameWindow({ first: 8, since: 1, until: 2 }, { first: 8, since: 1, until: 3 }), false);
});
