// Расчёты Solana по одному: порядок, ошибка не держит очередь, снятая задача уходит. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { makeQueue } from "../src/one-at-a-time.mjs";

const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
const tick = () => new Promise((r) => setImmediate(r));

test("второй расчёт ждёт первого, ошибка первого очередь не останавливает", async () => {
  const q = makeQueue(), a = gate(), log = [];
  const one = q.run(async () => { log.push("1 start"); await a.p; throw new Error("429"); });
  const two = q.run(async () => { log.push("2 start"); return 2; }, { onWait: () => log.push("2 waits") });
  await tick();
  assert.deepEqual(log, ["2 waits", "1 start"]);
  a.open();
  await assert.rejects(one, /429/);
  assert.equal(await two, 2);
  assert.equal(q.busySec(), 0);
});

test("снятая задача перестаёт ждать, следующая всё равно не обгоняет идущую", async () => {
  const q = makeQueue({ pollMs: 5 }), a = gate(), log = [];
  const one = q.run(async () => { await a.p; log.push("1 done"); });
  const two = q.run(async () => { log.push("2 ran"); }, { cancelled: () => true });
  const three = q.run(async () => { log.push("3 ran"); });
  await assert.rejects(two, (e) => e.cancelled === true);
  assert.deepEqual(log, []);
  a.open();
  await Promise.all([one, three]);
  assert.deepEqual(log, ["1 done", "3 ran"]);
});
