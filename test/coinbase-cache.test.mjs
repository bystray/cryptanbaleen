// Кэш курса Coinbase: повторный вызов в тот же час не ходит в сеть, позже докачивает только хвост. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ethUsdCoinbase } from "../src/price.mjs";

const H = 3_600_000;
const mkFetch = (log, fail = false) => async (url) => {
  log.push(url);
  if (fail) return { ok: false, status: 429, json: async () => [] };
  const s = Date.parse(new URL(url).searchParams.get("start")), e = Date.parse(new URL(url).searchParams.get("end"));
  const rows = [];
  for (let t = Math.ceil(s / H) * H; t < e; t += H) rows.push([t / 1000, 0, 0, t / H, 0, 0]); // open = номер часа
  return { ok: true, status: 200, json: async () => rows };
};
const file = () => join(mkdtempSync(join(tmpdir(), "cb-")), "r.json");

test("первый вызов читает ряд целиком и пишет кэш, повтор в тот же час — без сети", async () => {
  const f = file(), log = [];
  const a = await ethUsdCoinbase(100 * H, 200 * H + 5, f, "ETH-USD", mkFetch(log));
  assert.equal(a.length, 101);
  const n = log.length;
  const b = await ethUsdCoinbase(100 * H, 200 * H + 50 * 60_000, f, "ETH-USD", mkFetch(log));
  assert.equal(log.length, n);
  assert.deepEqual(b, a);
});

test("через несколько часов докачивается только хвост, ряд сшивается без дыр и повторов", async () => {
  const f = file(), log = [];
  await ethUsdCoinbase(100 * H, 200 * H, f, "ETH-USD", mkFetch(log));
  log.length = 0;
  const s = await ethUsdCoinbase(100 * H, 205 * H, f, "ETH-USD", mkFetch(log));
  assert.equal(log.length, 1);
  assert.equal(Date.parse(new URL(log[0]).searchParams.get("start")), 176 * H); // с запасом в сутки
  assert.deepEqual(s.map((p) => p[0] / H), Array.from({ length: 105 }, (_, i) => 100 + i));
  assert.equal(JSON.parse(readFileSync(f, "utf8")).to, 205 * H);
});

test("Coinbase недоступен, а кэш есть — отдаётся кэш; без кэша ошибка", async () => {
  const f = file();
  await ethUsdCoinbase(100 * H, 200 * H, f, "ETH-USD", mkFetch([]));
  const s = await ethUsdCoinbase(100 * H, 210 * H, f, "ETH-USD", mkFetch([], true));
  assert.equal(s.length, 100);
  await assert.rejects(() => ethUsdCoinbase(100 * H, 210 * H, file(), "ETH-USD", mkFetch([], true)), /Coinbase HTTP 429/);
});

test("кэш, начинающийся позже нужного, не используется", async () => {
  const f = file(), log = [];
  writeFileSync(f, JSON.stringify({ from: 150 * H, to: 200 * H, series: [[150 * H, 1]] }));
  const s = await ethUsdCoinbase(100 * H, 200 * H, f, "ETH-USD", mkFetch(log));
  assert.equal(s[0][0], 100 * H);
  assert.equal(log.length, 1);
});
