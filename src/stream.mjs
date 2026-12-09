// Потоковый режим: один проход по логам токена и сделкам пула, LIFO по всем кошелькам в памяти.
// На диск идёт только итог: позиции, открытые партии и курсор блока (журнал не хранится).
//
// Правила (те же, что в режиме прохода назад, src/position.mjs):
//  - нетто токена кошелька по транзакции; пул, кривая, адрес токена и нулевой адрес — не кошельки;
//  - в транзакции со Swap пула токена: нетто > 0 при покупке — партия по цене свопа, нетто < 0 при продаже — списание LIFO
//    с результатом по цене свопа;
//  - иначе (перевод): получатель наследует вход отправителя (средневзвешенная цена его партий с ценой, время старейшей,
//    объём min(перевод, остаток отправителя)), остаток перевода — партия без цены;
//  - курс ETH/USD: часовая свеча, линейно между открытиями часов (в потоке запрос курса из цепи на каждую сделку слишком дорог).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { V4_SWAP, CURVE_BUY, CURVE_SELL } from "./price.mjs";
import { buyPriceWithFee, sellPriceWithFee } from "./fee.mjs";

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const EPS = 0.001;
const ZERO = "0x0000000000000000000000000000000000000000";
const hex = (n) => "0x" + n.toString(16);
const uword = (d, i) => BigInt("0x" + d.slice(2 + i * 64, 2 + (i + 1) * 64));
const sword = (d, i) => BigInt.asIntN(256, uword(d, i));

/** Время блока по якорям (раз в step блоков), линейно между ними. Якоря кэшируются в файл. */
export async function blockClock(c, { from, to, step = 50_000, cachePath }) {
  let anchors = [];
  if (cachePath && existsSync(cachePath)) anchors = JSON.parse(readFileSync(cachePath, "utf8"));
  const have = new Set(anchors.map((a) => a[0]));
  const need = [];
  for (let b = from; b <= to + step; b += step) if (!have.has(b)) need.push(b);
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < need.length) {
      const b = need[i++];
      const r = await c.call("eth_getBlockByNumber", [hex(b), false]);
      if (r) anchors.push([b, parseInt(r.timestamp, 16)]);
    }
  }));
  anchors.sort((a, b) => a[0] - b[0]);
  if (cachePath) writeFileSync(cachePath, JSON.stringify(anchors));
  return (block) => {
    let lo = 0, hi = anchors.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (anchors[m][0] <= block) lo = m; else hi = m; }
    const [b0, t0] = anchors[lo], [b1, t1] = anchors[hi];
    return (t0 + ((t1 - t0) * (block - b0)) / (b1 - b0)) * 1000;
  };
}

/* свечу нового часа Coinbase отдаёт не сразу (у HYPE — больше минуты): столько после конца ряда курс ещё не считается устаревшим */
const CANDLE_LATE = 15 * 60_000;

/** Курс ETH/USD из часовых свечей, линейно. series = [[ms, usd], ...]. */
export function linearRate(series) {
  return (ms) => {
    let lo = 0, hi = series.length - 1;
    if (ms <= series[0][0]) throw new Error("time before the rate series: " + new Date(ms).toISOString());
    const end = series[hi][0] + 3600_000;
    if (ms >= end + CANDLE_LATE) throw new Error("time after the rate series: " + new Date(ms).toISOString());
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (series[m][0] <= ms) lo = m; else hi = m; }
    const [t0, v0] = series[lo], [t1, v1] = series[hi];
    // пока свечи нового часа нет, держится значение на конец часа, дальше прямую не продолжаем
    return t1 === t0 ? v0 : v0 + ((v1 - v0) * (Math.min(ms, end) - t0)) / (t1 - t0);
  };
}

async function range(c, filter) {
  const r = await c.call("eth_getLogs", [filter], 9);
  if (r.length >= 10000) { const e = new Error("too_many_events"); e.tooMany = true; throw e; }
  return r;
}

// Узел принимает по одному значению в позиции темы без ограничения окна, поэтому покупка и продажа кривой читаются отдельно;
// кривая активна только в диапазоне cfg.curveRange (до листинга), вне его не читается.
async function curveLogs(c, cfg, f, lo, hi) {
  if (!cfg.curve) return [];
  const [cl, ch] = cfg.curveRange ?? [0, Infinity];
  if (hi < cl || lo > ch) return [];
  const g = { fromBlock: hex(Math.max(lo, cl)), toBlock: hex(Math.min(hi, ch)) };
  const [b, s] = await Promise.all([
    range(c, { ...g, address: cfg.curve, topics: [CURVE_BUY] }),
    range(c, { ...g, address: cfg.curve, topics: [CURVE_SELL] }),
  ]);
  return [...b, ...s];
}

/** Три потока логов окна: Transfer токена, Swap v4 пула по poolId, события кривой. */
async function fetchWindow(c, cfg, lo, hi) {
  const f = { fromBlock: hex(lo), toBlock: hex(hi) };
  const reqs = [
    range(c, { ...f, address: cfg.token, topics: [TRANSFER] }),
    cfg.poolId ? range(c, { ...f, address: cfg.manager, topics: [V4_SWAP, cfg.poolId] }) : [], // на кривой пула ещё нет
    curveLogs(c, cfg, f, lo, hi),
  ];
  return Promise.all(reqs);
}

export function newState() { return { stacks: new Map(), cursor: null, ohlc: new Map(), ohlc1m: new Map(), links: new Map(), codes: new Map() }; }
/** Минутные свечи нужны графику только для периодов до суток; 2 часа сверх — на крайнюю свечу. */
export const MINUTE_KEEP_MS = 26 * 3_600_000;
function addCandle(map, key, px) {
  const c = map.get(key);
  if (c) { if (px > c[1]) c[1] = px; if (px < c[2]) c[2] = px; c[3] = px; } else map.set(key, [px, px, px, px]);
}
/** Связь «кошелёк → кошелёк»: переводы вне сделок на пуле. Хранится сумма, число переводов, первый и последний (сек). */
function addLink(st, src, dst, tokens, ms) {
  const k = src + "|" + dst, sec = Math.round(ms / 1000), e = st.links.get(k);
  if (e) { e[0] += tokens; e[1]++; if (sec < e[2]) e[2] = sec; if (sec > e[3]) e[3] = sec; } else st.links.set(k, [tokens, 1, sec, sec]);
}
const ACT_DAYS = 14;
const stackOf = (st, a) => st.stacks.get(a) ?? st.stacks.set(a, { lots: [], realized: 0, unk: 0, bal: 0, peak: 0, buys: 0, acts: [], trades: [], ntr: 0 }).get(a);
/** Операция кошелька для окна сделок: код 1 покупка, 2 продажа, 3 приход переводом, 4 уход переводом; хранятся последние MAX_TRADES. */
const MAX_TRADES = 400;
function pushTrade(s, ms, code, tokens, px, peer = null) {
  s.ntr++;
  s.trades.push([Math.round(ms / 1000), code, +tokens.toPrecision(10), px ? +px.toPrecision(8) : null, peer]);
  if (s.trades.length > MAX_TRADES) s.trades.shift();
}
/** Сделка кошелька на пуле: хранятся только последние ACT_DAYS суток ([время мс, +1 покупка / −1 продажа]). */
function pushAct(s, ms, side) {
  s.acts.push([Math.round(ms), side]);
  const cut = ms - ACT_DAYS * 86_400_000;
  while (s.acts.length && s.acts[0][0] < cut) s.acts.shift();
}

function avgPriced(s) {
  let rem = 0, cost = 0, at = null;
  for (const l of s.lots) if (l.px && l.amt > EPS) { rem += l.amt; cost += l.amt * l.px; if (at == null) at = l.at; }
  return rem > EPS ? { rem, px: cost / rem, at } : null;
}

function consume(s, amt, px) {
  let need = amt;
  while (need > EPS && s.lots.length) {
    const l = s.lots[s.lots.length - 1];
    const take = Math.min(need, l.amt);
    if (px != null) { if (l.px) s.realized += take * (px - l.px); else s.unk += take; }
    l.amt -= take; need -= take;
    if (l.amt <= EPS) s.lots.pop();
  }
}

/**
 * Одна транзакция: общее правило для всех сетей. nets — нетто токена по кошелькам (пулы уже исключены), ms — время,
 * side — "buy" / "sell", если в транзакции есть сделка на пуле, иначе null; px — цена сделки в долларах (null, если цены нет);
 * side "both" — в одной транзакции и покупка, и продажа (роутер свёл двух трейдеров): получатели покупают по buyPx, уходящие продают по sellPx;
 * isContract(address) — отправитель-программа цену входа не передаёт.
 */
export async function applyTx(st, { nets, ms, side, px, buyPx = px, sellPx = px, src, isContract, candle = true, stats = {} }) {
  if (px && candle) {
    st.last = { px, at: ms, src };
    addCandle(st.ohlc, Math.floor(ms / 3_600_000) * 3_600_000, px);
    const m = Math.floor(ms / 60_000) * 60_000;
    addCandle(st.ohlc1m, m, px);
    // ключи идут по времени, поэтому устаревшие всегда в начале
    for (const k of st.ohlc1m.keys()) { if (k >= m - MINUTE_KEEP_MS) break; st.ohlc1m.delete(k); }
  }

  const neg = [], pos = [];
  for (const [a, n] of nets) { if (n < -EPS) neg.push([a, -n]); else if (n > EPS) pos.push([a, n]); }
  for (const [a, n] of nets) { const s = stackOf(st, a); s.bal += n; if (s.bal > s.peak) s.peak = s.bal; }
  // партнёр-отправитель для наследования: самый крупный уходящий кошелёк
  neg.sort((x, y) => y[1] - x[1]);
  const partner = neg.length ? neg[0][0] : null;
  // наследование только в переводах вне сделок на пуле (в сделке получатели без покупки — комиссии и посредники — цену не получают)
  let pre = partner && !side ? avgPriced(stackOf(st, partner)) : null;
  // отправитель-контракт (фабрика запуска, хранитель ликвидности, раздача) цену входа не передаёт: получатель остаётся без цены, как «получил от контракта»
  if (pre && isContract && (await isContract(partner))) { pre = null; stats.fromContract = (stats.fromContract || 0) + 1; }
  let avail = pre ? pre.rem : 0;
  const newLots = [];
  for (const [a, n] of pos) {
    if (side === "buy" || side === "both") { newLots.push([a, { amt: n, px: buyPx, at: ms, inh: false }]); const s = stackOf(st, a); s.buys++; pushAct(s, ms, 1); pushTrade(s, ms, 1, n, buyPx); continue; }
    if (pre && avail > EPS) {
      const take = Math.min(n, avail);
      avail -= take;
      newLots.push([a, { amt: take, px: pre.px, at: pre.at, inh: true }]);
      if (n - take > EPS) newLots.push([a, { amt: n - take, px: null, at: ms, inh: false }]);
    } else {
      newLots.push([a, { amt: n, px: null, at: ms, inh: false }]);
    }
    pushTrade(stackOf(st, a), ms, 3, n, null, partner && partner !== a ? partner : null);
    if (!side && partner && partner !== a) addLink(st, partner, a, n, ms);
  }
  const recv = pos.length ? pos.reduce((m, x) => (x[1] > m[1] ? x : m))[0] : null;
  for (const [a, n] of neg) {
    const s = stackOf(st, a), sold = side === "sell" || side === "both";
    consume(s, n, sold ? sellPx : null);
    if (sold) pushAct(s, ms, -1);
    pushTrade(s, ms, sold ? 2 : 4, n, sold ? sellPx : null, sold || recv === a ? null : recv);
  }
  for (const [a, l] of newLots) stackOf(st, a).lots.push(l);
}

/** Применяет одно окно логов к состоянию. */
export async function applyWindow(st, cfg, clock, rate, T, S, K, stats) {
  const swaps = new Map(); // tx → {eth, tok} суммой и отдельно покупки (buy) и продажи (sell) по модулю
  for (const l of S) {
    const e = swaps.get(l.transactionHash) ?? { eth: 0n, tok: 0n, buy: { eth: 0n, tok: 0n }, sell: { eth: 0n, tok: 0n } };
    const eth = sword(l.data, 0), tok = sword(l.data, 1);
    e.eth += eth; e.tok += tok;
    if (eth !== 0n && tok !== 0n && (eth > 0n) !== (tok > 0n)) { const k = tok > 0n ? e.buy : e.sell; k.eth += eth < 0n ? -eth : eth; k.tok += tok < 0n ? -tok : tok; }
    swaps.set(l.transactionHash, e);
  }
  const curves = new Map();
  for (const l of K) {
    const e = curves.get(l.transactionHash) ?? { eth: 0n, tok: 0n, side: null };
    if (l.topics[0] === CURVE_BUY) { e.eth += uword(l.data, 0); e.tok += uword(l.data, 1); e.side = "buy"; }
    else { e.tok += uword(l.data, 0); e.eth += uword(l.data, 1); e.side = "sell"; }
    curves.set(l.transactionHash, e);
  }
  const byTx = new Map();
  for (const l of T) {
    const arr = byTx.get(l.transactionHash) ?? byTx.set(l.transactionHash, { block: parseInt(l.blockNumber, 16), logs: [] }).get(l.transactionHash);
    arr.logs.push(l);
  }
  for (const [tx, { block, logs }] of byTx) {
    const nets = new Map();
    for (const l of logs) {
      const v = Number(BigInt(l.data)) / 10 ** cfg.decimals;
      const a = "0x" + l.topics[1].slice(26), b = "0x" + l.topics[2].slice(26);
      if (!cfg.skip.has(a)) nets.set(a, (nets.get(a) || 0) - v);
      if (!cfg.skip.has(b)) nets.set(b, (nets.get(b) || 0) + v);
    }
    const ms = clock(block);
    // сделка: Swap v4 или событие кривой с противоположными знаками суммы
    let deal = null;
    const v4 = swaps.get(tx);
    let both = null;
    if (v4 && v4.buy.tok > 0n && v4.sell.tok > 0n) {
      /* покупка и продажа в одной транзакции: суммировать их нельзя, цена вышла бы из разности двух сделок */
      const per = (k) => (Number(k.eth) / 1e18) / (Number(k.tok) / 10 ** cfg.decimals);
      deal = both = { side: "both", ethPerBuy: per(v4.buy), ethPerSell: per(v4.sell), src: "v4" };
      both.ethPerTok = (Number(v4.buy.eth + v4.sell.eth) / 1e18) / (Number(v4.buy.tok + v4.sell.tok) / 10 ** cfg.decimals);
    } else if (v4 && v4.eth !== 0n && v4.tok !== 0n && (v4.eth > 0n) !== (v4.tok > 0n)) {
      deal = { side: v4.tok > 0n ? "buy" : "sell", ethPerTok: Math.abs(Number(v4.eth) / 1e18) / Math.abs(Number(v4.tok) / 10 ** cfg.decimals), src: "v4" };
    } else if (curves.has(tx)) {
      const k = curves.get(tx);
      if (k.eth > 0n && k.tok > 0n) deal = { side: k.side, ethPerTok: Number(k.eth) / 1e18 / (Number(k.tok) / 10 ** cfg.decimals), src: "curve" };
    }
    const px = deal ? deal.ethPerTok * rate(ms) : null; // рыночная цена: свечи и «последняя цена»
    /* цены партий — с комиссией хука (cfg.fee); на кривой запуска комиссия не учитывается */
    const f = deal?.src === "v4" ? (cfg.fee || 0) : 0;
    if (deal) stats[deal.src] = (stats[deal.src] || 0) + 1;
    if (both) stats.both = (stats.both || 0) + 1;
    const feePx = both ? { buyPx: buyPriceWithFee(both.ethPerBuy * rate(ms), f), sellPx: sellPriceWithFee(both.ethPerSell * rate(ms), f) }
      : f && deal ? { buyPx: buyPriceWithFee(px, f), sellPx: sellPriceWithFee(px, f) } : {};
    await applyTx(st, { nets, ms, side: deal ? deal.side : null, px, ...feePx, src: deal ? deal.src : null, isContract: cfg.isContract, stats });
  }
}

/** Проход по блокам from..to окнами с дроблением при 10 000 событий. Возвращает счётчики. */
export async function runStream(c, cfg, st, { from, to, rate, clock, span0 = 2_000_000, onWindow }) {
  const stats = { windows: 0, splits: 0, transfers: 0, swaps: 0, curve: 0, tx: 0, calls0: c.stats.calls };
  /* Контракт или нет: размер кода отправителя больше 200 байт (смарт-аккаунты и прокси кошельков короче). Результат кэшируется в состоянии. */
  const isContract = async (a) => {
    if (st.codes.has(a)) return st.codes.get(a);
    const code = await c.call("eth_getCode", [a, "latest"], 9);
    const big = (code.length - 2) / 2 > 200;
    st.codes.set(a, big);
    return big;
  };
  const cfgx = { ...cfg, isContract };
  let lo = from, span = span0;
  while (lo <= to) {
    const hi = Math.min(to, lo + span - 1);
    let w;
    try { w = await fetchWindow(c, cfg, lo, hi); }
    catch (e) {
      if ((e.tooMany || e.rpc) && span > 500) { span = Math.floor(span / 2); stats.splits++; continue; }
      throw e;
    }
    const [T, S, K] = w;
    stats.windows++; stats.transfers += T.length; stats.swaps += S.length; stats.curve += K.length;
    await applyWindow(st, cfgx, clock, rate, T, S, K, stats);
    st.cursor = hi;
    if (onWindow) onWindow({ lo, hi, T: T.length, S: S.length });
    lo = hi + 1;
    if (Math.max(T.length, S.length) < 3000) span = Math.min(10_000_000, span * 2);
  }
  stats.calls = c.stats.calls - stats.calls0;
  return stats;
}

/** Строки позиций для хранилища и сверки. */
export function exportRows(st, cfg) {
  const rows = [];
  for (const [wallet, s] of st.stacks) {
    const lots = s.lots.filter((l) => l.amt > EPS);
    // кошелёк с историей остаётся в выгрузке и после полного выхода: иначе при обновлении в базе зависает его старый остаток
    if (!lots.length && !s.ntr && Math.abs(s.realized) < 1e-9 && !s.unk) continue;
    const rem = lots.reduce((x, l) => x + l.amt, 0);
    const priced = lots.filter((l) => l.px);
    const pAmt = priced.reduce((x, l) => x + l.amt, 0);
    const cost = priced.reduce((x, l) => x + l.amt * l.px, 0);
    rows.push({
      wallet, balance: s.bal, remaining: rem, priced_amount: pAmt, unpriced_amount: rem - pAmt, cost_usd: cost,
      entry_usd: pAmt > EPS ? cost / pAmt : null,
      entry_at: priced.length ? new Date(priced[0].at) : lots.length ? new Date(lots[0].at) : null,
      realized_usd: s.realized, realized_unknown: s.unk, peak: s.peak, buys: s.buys, acts: s.acts, trades: s.trades, ntr: s.ntr, status: "stream",
      lots: lots.map((l) => ({ amt: l.amt, px: l.px, at: new Date(l.at), inherited: l.inh })),
    });
  }
  return rows;
}

/** Восстановление состояния из строк хранилища (для инкрементального обновления). */
export function stateFromRows(rows, cursor) {
  const st = newState();
  st.cursor = cursor;
  for (const r of rows) {
    const lots = JSON.parse(r.lots).map(([amt, px, at, inh]) => ({ amt, px, at: Date.parse(at), inh: !!inh }));
    st.stacks.set(r.wallet, { lots, realized: r.realized_usd, unk: r.realized_unknown ?? 0, bal: r.balance, peak: r.peak ?? r.balance, buys: r.buys ?? 0, acts: JSON.parse(r.acts || "[]"), trades: JSON.parse(r.trades || "[]"), ntr: r.ntr ?? 0 });
  }
  return st;
}
