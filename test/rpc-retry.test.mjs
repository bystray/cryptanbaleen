// Повтор при 429: паузы, Retry-After, общая пауза на узел. Без сети: fetch и время подменены.
import test from "node:test";
import assert from "node:assert/strict";
import { makeClient, retryDelay } from "../src/resolver.mjs";

let base = 0;
function harness(statuses, headers = {}) {
  base += 1e12; // у каждого теста своя шкала времени: общая пауза на узел живёт между клиентами
  let t = base, i = 0;
  const sleeps = [];
  const fetchFn = async () => {
    const status = statuses[Math.min(i++, statuses.length - 1)];
    return { status, headers: { get: (k) => headers[k] ?? null }, json: async () => ({ result: "0x1" }) };
  };
  const c = makeClient("robinhood", { fetchFn, now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; } });
  return { c, sleeps, calls: () => i };
}

test("паузы: 429 растёт вдвое до минуты и уважает Retry-After, прочие сбои линейно", () => {
  const e429 = new Error("HTTP 429");
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((i) => retryDelay(e429, i)), [2000, 4000, 8000, 16000, 32000, 60000, 60000]);
  assert.equal(retryDelay(e429, 0, 10), 10_000);
  assert.equal(retryDelay(e429, 0, 600), 60_000);
  assert.equal(retryDelay(new Error("HTTP 503"), 1), 3000);
});

test("429 четыре раза подряд больше не обрывает запрос: с пятой попытки приходит ответ", async () => {
  const h = harness([429, 429, 429, 429, 200]);
  assert.equal(await h.c.call("eth_blockNumber", []), "0x1");
  assert.equal(h.calls(), 5);
  assert.deepEqual(h.sleeps, [2000, 4000, 8000, 16000], "перед повтором ждёт общую паузу узла");
});

test("постоянный 429: шесть попыток и ошибка, остальные коды — по-прежнему четыре", async () => {
  const a = harness([429]);
  await assert.rejects(() => a.c.call("x", []), /HTTP 429/);
  assert.equal(a.calls(), 6);
  const b = harness([503]);
  await assert.rejects(() => b.c.call("x", []), /HTTP 503/);
  assert.equal(b.calls(), 4);
});

test("Retry-After длиннее обычной паузы удлиняет ожидание", async () => {
  const h = harness([429, 200], { "retry-after": "9" });
  await h.c.call("x", []);
  assert.deepEqual(h.sleeps, [9000]);
});

test("429 одного клиента задерживает запросы другого к тому же узлу", async () => {
  base += 1e12;
  let t = base;
  const sleeps = [];
  const sleep = async (ms) => { sleeps.push(ms); t += ms; };
  let n = 0;
  const f1 = async () => (n++ === 0 ? { status: 429, headers: { get: () => null }, json: async () => ({}) } : { status: 200, headers: { get: () => null }, json: async () => ({ result: "a" }) });
  const f2 = async () => ({ status: 200, headers: { get: () => null }, json: async () => ({ result: "b" }) });
  const c1 = makeClient("robinhood", { fetchFn: f1, now: () => t, sleep });
  const c2 = makeClient("robinhood", { fetchFn: f2, now: () => t, sleep });
  const first = c1.call("x", []);
  await new Promise((r) => setImmediate(r));
  assert.equal(await c2.call("y", []), "b");
  await first;
  assert.ok(sleeps.length >= 1 && sleeps[0] >= 1500, "второй клиент сначала пережидает паузу: " + sleeps);
});
