// Курс котировки-токена к доллару по часам, когда пул торгуется не к нативной монете (например DEEPFI / wNVDAx на Elysium).
// Источник — часовые свечи пула котировки к стейблу на GeckoTerminal; пул не торгуется каждый час, поэтому пропуски
// заполняются последней ценой, а ряд тянется до текущего часа: курс нужен и для часов без сделок.

import { readFileSync, writeFileSync, existsSync } from "node:fs";

const HOUR = 3600_000;

/** Часовые свечи пула: [[ms, open, close], ...] по возрастанию, не раньше fromMs. */
async function fetchCandles(network, pool, fromMs, toMs, fetchFn) {
  const byTime = new Map();
  let before = Math.floor(toMs / 1000) + 3600;
  for (let page = 0; page < 12; page++) {
    let j = null;
    for (let i = 0; i < 4; i++) {
      const r = await fetchFn(`https://api.geckoterminal.com/api/v2/networks/${network}/pools/${pool}/ohlcv/hour?aggregate=1&limit=1000&currency=usd&before_timestamp=${before}`, { headers: { accept: "application/json" } });
      j = await r.json().catch(() => null);
      if (r.ok && !j?.status?.error_code) break;
      if (i === 3) throw new Error("GeckoTerminal HTTP " + r.status + " (rate of the quote token)");
      await new Promise((done) => setTimeout(done, 8000 * (i + 1)));
    }
    const list = j?.data?.attributes?.ohlcv_list ?? [];
    if (!list.length) break;
    for (const [t, o, , , c] of list) byTime.set(t * 1000, [o, c]);
    const oldest = Math.min(...list.map((x) => x[0])) * 1000;
    /* неполная страница — не конец истории: у редко торгуемого пула свечей в ней мало, а старые есть */
    if (oldest <= fromMs || oldest >= before * 1000) break;
    before = Math.floor(oldest / 1000);
  }
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([t, [o, c]]) => [t, o, c]);
}

/** Часовой ряд [[ms, usd], ...] без пропусков до текущего часа. Кэш — файл; пересчитываются последние часы. */
export function fillHours(candles, toMs) {
  if (!candles.length) return [];
  const series = [];
  let i = 0, last = candles[0][1];
  for (let t = candles[0][0]; t <= toMs; t += HOUR) {
    while (i < candles.length && candles[i][0] < t) { last = candles[i][2]; i++; }
    if (i < candles.length && candles[i][0] === t) { last = candles[i][1]; }
    series.push([t, last]);
  }
  return series;
}

export async function quoteTokenUsd({ network, geckoPool, fromMs, toMs = Date.now(), cachePath = null, fetchFn = fetch }) {
  const nowHour = Math.floor(toMs / HOUR) * HOUR;
  let cached = null;
  if (cachePath && existsSync(cachePath)) {
    try { cached = JSON.parse(readFileSync(cachePath, "utf8")); } catch { cached = null; }
    if (cached && (cached.pool !== geckoPool || cached.from > fromMs)) cached = null;
    if (cached && cached.to >= nowHour) return cached.series;
  }
  /* ряд уже есть: дочитываются только последние сутки, иначе вся история пула */
  const since = cached ? cached.to - 24 * HOUR : fromMs;
  const fresh = await fetchCandles(network, geckoPool, since, toMs, fetchFn);
  const old = cached ? cached.series.filter((p) => p[0] < since) : [];
  const merged = new Map(old.map((p) => [p[0], [p[1], p[1]]]));
  for (const [t, o, c] of fresh) merged.set(t, [o, c]);
  const candles = [...merged.entries()].sort((a, b) => a[0] - b[0]).map(([t, [o, c]]) => [t, o, c]);
  const series = fillHours(candles, nowHour);
  if (!series.length) throw new Error("no candles for the quote token pool " + geckoPool);
  if (cachePath) writeFileSync(cachePath, JSON.stringify({ pool: geckoPool, from: Math.min(fromMs, series[0][0]), to: nowHour, series }));
  return series;
}
