// Цена сделки из события Swap (Uniswap v4 PoolManager) и курс котировки к доллару.
// Прототип: один пул токена, котировка нативная (ETH). Остальное помечается «без цены».
// Правила — из crypton-jobs/TRADES-VS-TRANSFERS-2026-10-11.md: сделка = транзакция со Swap пула токена,
// сторона кошелька противоположна нетто пула; перевод без Swap остаётся переводом без цены.

import { readFileSync, writeFileSync, existsSync } from "node:fs";

// v4: Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96,
//          uint128 liquidity, int24 tick, uint24 fee). Суммы — с точки зрения того, кто меняет:
//          отрицательное — он заплатил, положительное — получил.
export const V4_SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";

const word = (data, i) => BigInt.asIntN(256, BigInt("0x" + data.slice(2 + i * 64, 2 + (i + 1) * 64)));

/** Сводит все Swap нашего пула в чеке: сколько токена и котировки прошло и в какую сторону. */
export function swapFromReceipt(receipt, pool, decimals) {
  let quote = 0n;
  let tok = 0n;
  let n = 0;
  for (const l of receipt.logs) {
    if (l.topics[0] !== V4_SWAP) continue;
    if (l.address.toLowerCase() !== pool.manager) continue;
    if (l.topics[1].toLowerCase() !== pool.poolId) continue;
    const a0 = word(l.data, 0);
    const a1 = word(l.data, 1);
    // котировка — валюта 0 (нативная, адрес 0 ниже любого токена), токен — валюта 1
    quote += a0;
    tok += a1;
    n++;
  }
  if (!n) return null;
  const q = Number(quote) / 1e18;
  const t = Number(tok) / 10 ** decimals;
  if (!(t !== 0) || q === 0 || Math.sign(q) === Math.sign(t)) return null; // встречные потоки обязательны
  return {
    swaps: n,
    // токен получил swapper (t>0) — это покупка токена
    side: t > 0 ? "buy" : "sell",
    quotePerToken: Math.abs(q) / Math.abs(t),
    tokenVolume: Math.abs(t),
  };
}

/** Курс ETH/USD по часам: публичный CoinGecko, один запрос на окно до 90 дней. Кэшируется в файл. */
export async function ethUsdSeries(fromMs, toMs, cachePath) {
  if (cachePath && existsSync(cachePath)) {
    const c = JSON.parse(readFileSync(cachePath, "utf8"));
    if (c.from <= fromMs && c.to >= toMs) return c.series;
  }
  const url = `https://api.coingecko.com/api/v3/coins/ethereum/market_chart/range?vs_currency=usd&from=${Math.floor(fromMs / 1000)}&to=${Math.floor(toMs / 1000)}`;
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error("CoinGecko HTTP " + r.status + " " + (await r.text()).slice(0, 120));
  const j = await r.json();
  const series = j.prices; // [[ms, usd], ...] — часовые точки при окне 2–90 дней
  if (cachePath) writeFileSync(cachePath, JSON.stringify({ from: fromMs, to: toMs, series }));
  return series;
}

export function rateAt(series, ms) {
  let lo = 0;
  let hi = series.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (series[mid][0] <= ms) lo = mid;
    else hi = mid;
  }
  return Math.abs(series[lo][0] - ms) <= Math.abs(series[hi][0] - ms) ? series[lo][1] : series[hi][1];
}

/**
 * Курс ETH/USD по часам из свечей Coinbase Exchange (публично, 300 свечей на запрос). Точка = открытие часа.
 * Кэш в файле: пока в нём есть текущий час, сеть не нужна; иначе докачиваются только последние сутки с запасом,
 * а не весь ряд (раньше каждое обновление любого токена тянуло всю историю заново). Нет связи с Coinbase, а ряд
 * в кэше есть, — отдаётся кэш: курс отстаёт на часы, это лучше сорванного обновления.
 */
export async function ethUsdCoinbase(fromMs, toMs, cachePath, product = "ETH-USD", fetchFn = fetch) {
  const HOUR = 3600_000;
  let cached = null;
  if (cachePath && existsSync(cachePath)) {
    try { cached = JSON.parse(readFileSync(cachePath, "utf8")); } catch { cached = null; }
    if (cached && !(cached.from <= fromMs)) cached = null; // кэш начинается позже нужного: ряд читается целиком
  }
  if (cached && Math.floor(cached.to / HOUR) >= Math.floor(toMs / HOUR)) return cached.series;
  const since = cached ? Math.max(fromMs, cached.to - 24 * HOUR) : fromMs;
  const byTime = new Map(cached ? cached.series.filter((p) => p[0] < since) : []);
  try {
    for (let s = since; s < toMs; s += 299 * HOUR) {
      const e = Math.min(toMs, s + 299 * HOUR);
      const r = await fetchFn(
        `https://api.exchange.coinbase.com/products/${product}/candles?granularity=3600&start=${new Date(s).toISOString()}&end=${new Date(e).toISOString()}`,
        { headers: { "user-agent": "research", accept: "application/json" } },
      );
      if (!r.ok) throw new Error("Coinbase HTTP " + r.status);
      for (const [t, , , open] of await r.json()) byTime.set(t * 1000, open); // [time, low, high, open, close, volume]
    }
  } catch (e) {
    if (cached) return cached.series;
    throw e;
  }
  const series = [...byTime.entries()].sort((a, b) => a[0] - b[0]);
  if (cachePath) writeFileSync(cachePath, JSON.stringify({ from: cached ? cached.from : fromMs, to: toMs, series }));
  return series;
}

// ── Кривая запуска (контракт 0x9525…3ad8 токена OffRouter): покупка и продажа до листинга в v4 ─────────────────
// Раскладка событий определена по данным, ABI контракта не проверен (контракт не верифицирован в доступных источниках):
//  покупка 0xec36bf57…: [ETH нетто, токенов получено, комиссия, комиссия 2]; tx.value = ETH нетто + 1 %
//  продажа 0x8113d738…: [токенов отдано, ETH получено, комиссия, комиссия 2]
export const CURVE_BUY = "0xec36bf571f136799e8dc0b0b8bea4b04d8bd3d43de838aab0d5fc21d4cbfc455";
export const CURVE_SELL = "0x8113d738abdcb6b38357e9d53a54a7157861a09031b453651f0fe7fe151f59df";
const uword = (data, i) => BigInt("0x" + data.slice(2 + i * 64, 2 + (i + 1) * 64));

export function curveFromReceipt(receipt, curve, decimals) {
  let eth = 0n, tok = 0n, n = 0, side = null;
  for (const l of receipt.logs) {
    if (l.address.toLowerCase() !== curve.address) continue;
    if (l.topics[0] === CURVE_BUY) { eth += uword(l.data, 0); tok += uword(l.data, 1); side = "buy"; n++; }
    else if (l.topics[0] === CURVE_SELL) { tok += uword(l.data, 0); eth += uword(l.data, 1); side = "sell"; n++; }
  }
  if (!n || tok === 0n || eth === 0n) return null;
  return { swaps: n, side, quotePerToken: Number(eth) / 1e18 / (Number(tok) / 10 ** decimals), tokenVolume: Number(tok) / 10 ** decimals, source: "curve" };
}

// ── Курс ETH/USD из пула USDG/WETH Uniswap v3 (0x52e6…71ca) в том же блоке ─────────────────────────────────
export const V3_SWAP = "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";

/**
 * Курс на блоке: последнее событие Swap пула не позже блока, цена из sqrtPriceX96 (token0 = WETH 18 знаков, token1 = USDG 6).
 * Принимается, если расходится со свечой не больше чем на maxDev, иначе берётся свеча. Результат кэшируется по блоку/200.
 */
export function makeRate(c, series, { pool = "0x52e65b17fb6e5ba00ed806f37afcd2daa50271ca", maxDev = 0.02 } = {}) {
  const cache = new Map();
  const stats = { chain: 0, candle_rejected: 0, candle_no_event: 0 };
  async function chainPrice(block) {
    for (const span of [1000, 20000, 400000]) {
      const logs = await c.call("eth_getLogs", [{ address: pool, fromBlock: "0x" + Math.max(0, block - span).toString(16), toBlock: "0x" + block.toString(16), topics: [V3_SWAP] }]);
      if (logs.length) {
        const l = logs[logs.length - 1];
        const sq = Number(uword(l.data, 2));
        return (sq / 2 ** 96) ** 2 * 1e12;
      }
    }
    return null;
  }
  const rate = async (block, ms) => {
    const key = Math.floor(block / 200);
    const cb = rateAt(series, ms);
    if (cache.has(key)) { const v = cache.get(key); return v && Math.abs(v / cb - 1) <= maxDev ? v : cb; }
    const v = await chainPrice(block);
    cache.set(key, v);
    if (v == null) { stats.candle_no_event++; return cb; }
    if (Math.abs(v / cb - 1) > maxDev) { stats.candle_rejected++; return cb; }
    stats.chain++;
    return v;
  };
  rate.stats = stats;
  return rate;
}
