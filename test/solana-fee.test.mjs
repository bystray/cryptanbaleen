import test from "node:test";
import assert from "node:assert/strict";
import { mainPool, readPoolFee, refreshPoolFee } from "../src/solana-fee.mjs";
import { feeInfo } from "../src/service.mjs";

const MINT = "Mint111";
const pair = (dexId, pairAddress, usd, labels = []) => ({ chainId: "solana", dexId, pairAddress, labels, liquidity: { usd }, baseToken: { address: MINT }, quoteToken: { address: "Q" } });
const fetcher = (answers) => async (url) => {
  const hit = Object.entries(answers).find(([k]) => url.includes(k));
  return hit ? { ok: true, json: async () => hit[1] } : { ok: false, status: 500 };
};
const memory = () => {
  const m = new Map();
  return { getMeta: async (a, k) => m.get(a + k) ?? null, setMeta: async (a, k, v) => void m.set(a + k, v) };
};

test("главный пул — самый крупный по ликвидности", () => {
  assert.equal(mainPool([pair("raydium", "small", 10), pair("meteora", "big", 500)], MINT).pairAddress, "big");
  assert.equal(mainPool([pair("raydium", "x", 10)], "other"), null);
});

test("ставка Raydium и Meteora DAMM v2; незнакомая площадка и расписание комиссии — без значка", async () => {
  const ds = (p) => ({ "dexscreener": { pairs: [p] } });
  assert.deepEqual(await readPoolFee(MINT, fetcher({ ...ds(pair("raydium", "R", 1)), "raydium.io": { data: [{ feeRate: 0.0205 }] } })), { rate: 0.0205, pool: "R" });
  const met = pair("meteora", "M", 1, ["DYN2"]);
  assert.deepEqual(await readPoolFee(MINT, fetcher({ ...ds(met), "meteora.ag": { pool_config: { base_fee_pct: 1 } } })), { rate: 0.01, pool: "M" });
  assert.equal((await readPoolFee(MINT, fetcher({ ...ds(met), "meteora.ag": { pool_config: { base_fee_pct: 50, is_fee_scheduler_active: true } } }))).rate, 0);
  assert.equal((await readPoolFee(MINT, fetcher(ds(pair("pumpswap", "P", 1))))).rate, 0);
  await assert.rejects(readPoolFee(MINT, fetcher({})));
});

test("ставка сохраняется, перечитывается раз в сутки и при новой площадке; сбой оставляет прежнюю", async () => {
  const store = memory(), t = { key: "x", address: MINT, chain: "solana" };
  let calls = 0, rate = 0.02, fail = false;
  const read = async () => { calls++; if (fail) throw new Error("down"); return { rate, pool: "P" }; };
  await refreshPoolFee(t, store, { read, now: 1e12 });
  await refreshPoolFee(t, store, { read, now: 1e12 + 1000 });
  assert.equal(calls, 1);
  assert.deepEqual(await feeInfo(t, store), { rate: 0.02, source: "pool", n: null, applied: true });
  fail = true;
  await refreshPoolFee(t, store, { read, now: 1e12 + 90_000_000 });
  await refreshPoolFee(t, store, { read, now: 1e12 + 90_001_000 });
  assert.equal(calls, 2);
  assert.equal((await feeInfo(t, store)).rate, 0.02);
  fail = false; rate = 0.01;
  await refreshPoolFee(t, store, { read, newVenue: true, now: 1e12 + 90_002_000 });
  assert.equal((await feeInfo(t, store)).rate, 0.01);
});
