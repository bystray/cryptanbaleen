import { test } from "node:test";
import assert from "node:assert/strict";
import { relayedSales } from "../src/relay.mjs";
import { ghostOf } from "../src/ghosts.mjs";

const T0 = 1_796_320_860;   // 3 декабря 18:01:00 UTC

test("перевод на кошелёк, который тут же продал: учитывается как продажа", () => {
  const trades = { B: [[T0, 3, 30_529_396, null, "A"], [T0 + 59, 2, 30_529_396, 3.4e-6, null]] };
  const r = relayedSales([["B", 30_529_396, T0]], (w) => trades[w] ?? null);
  assert.equal(Math.round(r.tokens), 30_529_396);
  assert.ok(Math.abs(r.usd - 30_529_396 * 3.4e-6) < 0.01);
  assert.equal(r.via.length, 1);
  assert.equal(r.via[0].lagSec, 59);
});

test("посредник не продал или продал через сутки: не считается", () => {
  const none = relayedSales([["B", 1000, T0]], () => [[T0, 3, 1000, null, "A"]]);
  assert.equal(none.tokens, 0);
  const late = relayedSales([["B", 1000, T0]], () => [[T0 + 24 * 3600, 2, 1000, 1e-6, null]]);
  assert.equal(late.tokens, 0);
  assert.equal(relayedSales([["B", 1000, T0]], () => null).tokens, 0);
});

test("посредник продал больше присланного: засчитывается только присланное", () => {
  const r = relayedSales([["B", 1000, T0]], () => [[T0 + 10, 2, 5000, 1e-6, null]]);
  assert.equal(r.tokens, 1000);
  assert.ok(Math.abs(r.usd - 1000 * 1e-6) < 1e-12);
});

test("ghostOf отдаёт переводы за период для проверки посредников", () => {
  const supply = 1_000_000_000, bal = 0;
  const trades = [[T0 - 86400, 1, 30_529_396, 5e-6, null], [T0, 4, 30_529_396, null, "B"]];
  const g = ghostOf({ balance: bal, trades }, (T0 - 3600) * 1000, supply);
  assert.equal(g.why, "moved");
  assert.deepEqual(g.moves, [["B", 30_529_396, T0]]);
});
