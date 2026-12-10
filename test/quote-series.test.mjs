// Курс токена-котировки (DEEPFI / wNVDAx): ряд по часам из свечей пула к стейблу и поле quote в настройках токена. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { fillHours, quoteTokenUsd } from "../src/quote-series.mjs";
import { parseToken } from "../src/registry.mjs";

const H = 3_600_000;

test("часы без сделок заполняются последней ценой, ряд тянется до текущего часа", () => {
  const s = fillHours([[H, 10, 12], [3 * H, 13, 14]], 5 * H);
  assert.deepEqual(s, [[H, 10], [2 * H, 12], [3 * H, 13], [4 * H, 14], [5 * H, 14]]);
});

test("свечи берутся из GeckoTerminal постранично и по ним строится ряд", async () => {
  const urls = [];
  const fetchFn = async (url) => {
    urls.push(url);
    return { ok: true, status: 200, json: async () => ({ data: { attributes: { ohlcv_list: [[3 * 3600, 13, 0, 0, 14, 1], [3600, 10, 0, 0, 12, 1]] } } }) };
  };
  const s = await quoteTokenUsd({ network: "elysium", geckoPool: "0x" + "6".repeat(64), fromMs: 0, toMs: 4 * H, fetchFn });
  assert.equal(urls.length, 2); // вторая страница показывает, что старее ничего нет
  assert.match(urls[0], /networks\/elysium\/pools\/0x6+\/ohlcv\/hour/);
  assert.deepEqual(s, [[H, 10], [2 * H, 12], [3 * H, 13], [4 * H, 14]]);
});

test("неполная страница не конец истории: старые свечи редко торгуемого пула дочитываются", async () => {
  const all = [3600, 2 * 3600, 3 * 3600].map((t) => [t, t / 3600, 0, 0, t / 3600, 1]);
  let calls = 0;
  const fetchFn = async (url) => {
    calls++;
    const before = Number(new URL(url).searchParams.get("before_timestamp"));
    const page = all.filter((c) => c[0] <= before).slice(-2); // граница включается, как может отдавать источник
    return { ok: true, status: 200, json: async () => ({ data: { attributes: { ohlcv_list: page } } }) };
  };
  const s = await quoteTokenUsd({ network: "solana", geckoPool: "pool", fromMs: 0, toMs: 3 * H, fetchFn });
  assert.deepEqual(s, [[H, 1], [2 * H, 2], [3 * H, 3]]);
  assert.ok(calls < 5, "запросы прекращаются, когда старее ничего нет: " + calls);
});

test("quote в настройках токена проверяется и сохраняется", () => {
  const good = { key: "deep", chain: "elysium", symbol: "DEEP", name: "Deep", address: "0x" + "a".repeat(40), decimals: 18, supply: 1e9, poolId: "0x" + "b".repeat(64), startBlock: 5,
    quote: { name: "wNVDAx", address: "0x" + "C".repeat(40), geckoPool: "0x" + "d".repeat(64), junk: 1 } };
  assert.deepEqual(parseToken(good).token.quote, { name: "wNVDAx", address: "0x" + "c".repeat(40), geckoPool: "0x" + "d".repeat(64) });
  assert.throws(() => parseToken({ ...good, quote: { name: "x", address: "bad", geckoPool: "0x1" } }), /quote/);
});
