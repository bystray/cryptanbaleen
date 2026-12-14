// История «стены китов» для администратора. Хранится только текущее состояние кошельков, поэтому прошлое восстанавливается
// по их сделкам тем же правилом LIFO, что и расчёт. Последняя точка берётся из сохранённых позиций, то есть совпадает с Заливом.
// Чистые вычисления: всё, что нужно из базы, приходит аргументами.

import { DUST, groupOf } from "./changes.mjs";

const EPS = 1e-9;
const HOUR = 3_600_000;
const MIN = 60_000;

/** Одна секунда событий: сначала наследуемая цена по состоянию до секунды, потом новые партии, потом списания. */
function step(stacks, group, { moved, isContract, onSell }) {
  const lotsOf = (w) => stacks.get(w) ?? stacks.set(w, []).get(w);
  const avail = new Map(), add = [];
  for (const e of group) {
    if (e.code === 1) add.push([e.w, { amt: e.tok, px: e.px, at: e.sec }]);
    if (e.code !== 3) continue;
    let pre = null;
    /* цена наследуется только в переводе вне сделки (у отправителя в ту же секунду уход переводом) и не от программы */
    if (e.peer && moved.has(e.peer + "|" + e.sec) && !isContract(e.peer)) {
      if (!avail.has(e.peer)) {
        const s = stateOf(lotsOf(e.peer));
        avail.set(e.peer, s.priced > EPS ? { rem: s.priced, px: s.entry, at: s.at } : null);
      }
      pre = avail.get(e.peer);
    }
    const take = pre ? Math.min(e.tok, pre.rem) : 0;
    if (take > EPS) { pre.rem -= take; add.push([e.w, { amt: take, px: pre.px, at: pre.at }]); }
    if (e.tok - take > EPS) add.push([e.w, { amt: e.tok - take, px: null, at: e.sec }]);
  }
  for (const [w, lot] of add) lotsOf(w).push(lot);
  for (const e of group) {
    if (e.code !== 2 && e.code !== 4) continue;
    const lots = lotsOf(e.w);
    let need = e.tok;
    while (need > EPS && lots.length) {
      const l = lots[lots.length - 1], k = Math.min(need, l.amt);
      if (e.code === 2) onSell?.(e, l, k);
      l.amt -= k; need -= k; if (l.amt <= EPS) lots.pop();
    }
  }
}

/** Остаток и средний вход по партиям с известной ценой. */
function stateOf(lots) {
  let rem = 0, priced = 0, cost = 0, at = null;
  for (const l of lots) { rem += l.amt; if (l.px) { priced += l.amt; cost += l.amt * l.px; if (l.at != null && (at == null || l.at < at)) at = l.at; } }
  return { rem, priced, cost, at, entry: priced > EPS ? cost / priced : null };
}

const round = (v, d) => +v.toPrecision(d);

/**
 * Минутные свечи за прошлое из сделок кошельков. Цены сделок включают комиссию хука, свечи — нет: комиссия снимается,
 * а то, что всё равно выходит за пределы часовой свечи (кривая без комиссии), прижимается к её краям.
 * recent — готовые минутные свечи (последние сутки), они главнее.
 */
export function minuteCandles(events, hours, recent = [], fee = 0) {
  const range = new Map(hours.map(([h, , hi, lo]) => [h, [lo, hi]]));
  const out = new Map();
  for (const e of events) {
    if ((e.code !== 1 && e.code !== 2) || !(e.px > 0)) continue;
    const ms = e.sec * 1000, r = range.get(Math.floor(ms / HOUR) * HOUR);
    if (!r) continue;
    const raw = fee > 0 && fee < 1 ? (e.code === 1 ? e.px * (1 - fee) : e.px / (1 - fee)) : e.px;
    const px = Math.min(r[1], Math.max(r[0], raw)), m = Math.floor(ms / MIN) * MIN, c = out.get(m);
    if (c) { c[1] = Math.max(c[1], px); c[2] = Math.min(c[2], px); c[3] = px; } else out.set(m, [px, px, px, px]);
  }
  for (const [m, o, h, l, c] of recent) out.set(m, [o, h, l, c]);
  return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([m, c]) => [m, ...c.map((v) => round(v, 6))]);
}

const GROUP_CODE = { small: 1, mid: 2, whale: 3 };

/**
 * Все державшие токен, а не только киты и средние: кошелёк и ряд [сек, группа, …] после каждой смены группы
 * (0 — не держит, 1 мелкий, 2 средний, 3 кит); now — группа по сохранённому остатку. Остаток считается как в Заливе:
 * больше DUST, от нынешнего назад по сделкам. Нужно плашкам «кошельки» и «метки» на прошлый момент.
 */
export function holderSeries({ rows, supply, skip = new Set() }) {
  const w = [], g = [], now = [];
  const code = (balance) => (balance > DUST ? GROUP_CODE[groupOf(balance, supply)] : 0);
  for (const r of rows) {
    if (skip.has(r.wallet)) continue;
    const trades = typeof r.trades === "string" ? JSON.parse(r.trades) : r.trades;
    const after = new Array(trades.length);
    let balance = r.balance;
    for (let i = trades.length - 1; i >= 0; i--) {
      after[i] = balance;
      balance -= (trades[i][1] === 1 || trades[i][1] === 3 ? 1 : -1) * trades[i][2];
    }
    const list = [];
    let last = code(balance);
    if (last) list.push(0, last);
    for (let i = 0; i < trades.length; i++) {
      if (i + 1 < trades.length && trades[i + 1][0] === trades[i][0]) continue; // в одной секунде важен итог
      const c = code(after[i]);
      if (c !== last) { list.push(trades[i][0], c); last = c; }
    }
    if (!list.length && !code(r.balance)) continue;
    w.push(r.wallet); g.push(list); now.push(code(r.balance));
  }
  return { w, g, now };
}

/**
 * Покупки и продажи китов и средних одним рядом [сек, группа (2 средний, 3 кит), +1 купил / −1 продал, номер в wallets, …]
 * по времени; переводы не считаются. Группа — по большей из долей до и после сделки: так первая покупка и полный выход
 * тоже попадают к киту. Остаток считается от нынешнего назад по сделкам.
 */
export function dealSeries({ rows, wallets, supply, fishMin = 0.05 }) {
  const byWallet = new Map(rows.map((r) => [r.wallet, r])), deals = [];
  wallets.forEach((wallet, n) => {
    const r = byWallet.get(wallet);
    const trades = typeof r.trades === "string" ? JSON.parse(r.trades) : r.trades;
    let after = r.balance;
    for (let i = trades.length - 1; i >= 0; i--) {
      const [sec, code, tok] = trades[i];
      const before = after - (code === 1 || code === 3 ? tok : -tok);
      const pct = (Math.max(before, after) / supply) * 100;
      if ((code === 1 || code === 2) && pct >= fishMin) deals.push([sec, pct >= 1 ? 3 : 2, code === 1 ? 1 : -1, n]);
      after = before;
    }
  });
  return deals.sort((a, b) => a[0] - b[0]).flat();
}

/**
 * Позиции кошельков на момент at (мс) в том же виде, что хранит база: по сделкам не позже момента тем же LIFO.
 * Остаток считается от нынешнего назад (точен), вход и заработанное — проигрышем сделок; где сделки обрезаны, остаток
 * до первой сохранённой цены не имеет, а пик берётся по тому, что видно. Кошелёк без остатка и сделок до момента опускается.
 */
export function positionsAt({ rows, supply, at, isContract = () => false }) {
  const limit = at / 1000, events = [], moved = new Set(), stacks = new Map(), kept = [];
  for (const r of rows) {
    const all = typeof r.trades === "string" ? JSON.parse(r.trades) : r.trades;
    let n = all.length, balance = r.balance;
    while (n > 0 && all[n - 1][0] > limit) { const [, code, tok] = all[--n]; balance -= code === 1 || code === 3 ? tok : -tok; }
    const trades = all.slice(0, n);
    let net = 0, peak = Math.max(0, balance), back = balance, buys = 0;
    for (let i = n - 1; i >= 0; i--) {
      const [, code, tok] = trades[i], d = code === 1 || code === 3 ? tok : -tok;
      back -= d; net += d; if (back > peak) peak = back; if (code === 1) buys++;
    }
    trades.forEach(([sec, code, tok, px, peer], i) => {
      events.push({ w: r.wallet, sec, code, tok, px, peer, i });
      if (code === 4) moved.add(r.wallet + "|" + sec);
    });
    const seed = balance - net;
    if (seed > supply * 1e-6) stacks.set(r.wallet, [{ amt: seed, px: null, at: null }]);
    if (!n && !(balance > EPS)) continue;
    kept.push({ r, trades, balance: Math.max(0, balance), peak, buys, ntr: Math.max(0, (r.ntr ?? all.length) - (all.length - n)) });
  }
  events.sort((a, b) => a.sec - b.sec || a.i - b.i);
  const realized = new Map(), unknown = new Map(), add = (m, w, v) => m.set(w, (m.get(w) ?? 0) + v);
  const onSell = (e, lot, k) => { if (lot.px && e.px > 0) add(realized, e.w, k * (e.px - lot.px)); else add(unknown, e.w, k); };
  const ctx = { moved, isContract, onSell };
  for (let k = 0; k < events.length;) {
    let j = k;
    while (j < events.length && events[j].sec === events[k].sec) j++;
    step(stacks, events.slice(k, j), ctx);
    k = j;
  }
  return kept.map(({ r, trades, balance, peak, buys, ntr }) => {
    const s = stateOf(stacks.get(r.wallet) ?? []);
    const acts = trades.filter((t) => t[1] === 1 || t[1] === 2).map((t) => [t[0] * 1000, t[1] === 1 ? 1 : -1]);
    return { wallet: r.wallet, balance, remaining: s.rem, priced_amount: s.priced, unpriced_amount: Math.max(0, s.rem - s.priced), cost_usd: s.cost,
      entry_usd: s.entry, entry_at: s.at != null ? new Date(s.at * 1000).toISOString() : null, realized_usd: realized.get(r.wallet) ?? 0, realized_unknown: unknown.get(r.wallet) ?? 0,
      peak, buys, acts: JSON.stringify(acts.slice(-200)), trades: JSON.stringify(trades), ntr };
  });
}

/**
 * rows — строки позиций (wallet, balance, remaining, entry_usd, trades, ntr); svc — служебные адреса токена; skip — мёртвые.
 * Возвращает по каждому кошельку, доходившему до fishMin доли эмиссии, ряд [сек, доля %, вход|0] после каждого изменения
 * и current — сохранённое состояние тех же кошельков.
 */
export function buildHistory({ rows, supply, svc = new Set(), skip = new Set(), isContract = () => false, hours = [], recent = [], fee = 0, fishMin = 0.05 }) {
  const events = [], moved = new Set(), stacks = new Map(), seeded = new Set();
  let partial = 0;
  for (const r of rows) {
    const trades = typeof r.trades === "string" ? JSON.parse(r.trades) : r.trades;
    let net = 0;
    trades.forEach(([sec, code, tok, px, peer], i) => {
      events.push({ w: r.wallet, sec, code, tok, px, peer, i });
      net += code === 1 || code === 3 ? tok : -tok;
      if (code === 4) moved.add(r.wallet + "|" + sec);
    });
    /* сделки есть не с начала (обрезаны или токен посчитан окном): остаток до первой из них цены не имеет */
    const seed = r.balance - net;
    if (seed > supply * 1e-6) { stacks.set(r.wallet, [{ amt: seed, px: null }]); seeded.add(r.wallet); partial++; }
  }
  events.sort((a, b) => a.sec - b.sec || a.i - b.i);

  const series = new Map();
  const record = (w, sec) => {
    const s = stateOf(stacks.get(w) ?? []);
    const point = [sec, round((s.rem / supply) * 100, 6), s.entry ? round(s.entry, 7) : 0];
    const list = series.get(w) ?? series.set(w, []).get(w), last = list[list.length - 1];
    if (last && last[0] === sec) list[list.length - 1] = point;
    else if (!last || last[1] !== point[1] || last[2] !== point[2]) list.push(point);
  };
  for (const w of seeded) record(w, 0);
  const ctx = { moved, isContract };
  for (let k = 0; k < events.length;) {
    let j = k;
    while (j < events.length && events[j].sec === events[k].sec) j++;
    const group = events.slice(k, j);
    step(stacks, group, ctx);
    for (const e of group) record(e.w, e.sec);
    k = j;
  }

  const wallets = [], points = [], current = [];
  let whales = 0, matched = 0;
  for (const r of rows) {
    if (skip.has(r.wallet) || svc.has(r.wallet)) continue;
    const list = series.get(r.wallet) ?? [];
    const pct = (r.remaining / supply) * 100, entry = r.entry_usd > 0 ? r.entry_usd : 0;
    if (!(pct >= fishMin) && !list.some((p) => p[1] >= fishMin)) continue;
    wallets.push(r.wallet);
    points.push(list);
    current.push([pct, entry]);
    /* сверка восстановления с сохранённым: по китам, как они видны на элементе */
    const end = list[list.length - 1] ?? [0, 0, 0];
    const stored = pct >= 1 && entry > 0, rebuilt = end[1] >= 1 && end[2] > 0;
    if (stored || rebuilt) { whales++; if (stored && rebuilt && Math.abs(end[2] / entry - 1) <= 0.005) matched++; }
  }
  return { wallets, points, current, minutes: minuteCandles(events, hours, recent, fee), check: { whales, matched }, partial };
}

/**
 * Медианы входов китов и средних во времени: [[сек, киты|0, средние|0], …], строка — когда значение изменилось, не чаще раза
 * в минуту. points — ряды buildHistory. Правило то же, что у элемента «стены»: киты от 1 % эмиссии, средние от fishMin до 1 %,
 * без цены входа не считаются; меньше трёх китов — линий нет (0).
 */
export function medianSeries(points, { fishMin = 0.05 } = {}) {
  const changes = [];
  points.forEach((list, w) => { for (const [sec, pct, e] of list) changes.push([sec, w, pct, e]); });
  changes.sort((a, b) => a[0] - b[0]);
  const whales = [], mids = [], held = new Array(points.length).fill(null), out = [];
  const place = (a, v) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; } return lo; };
  const median = (a) => { const m = a.length >> 1; return !a.length ? 0 : a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  let med = 0, mid = 0;
  for (let k = 0; k < changes.length;) {
    const minute = Math.floor(changes[k][0] / 60);
    let sec = changes[k][0];
    for (; k < changes.length && Math.floor(changes[k][0] / 60) === minute; k++) {
      const [at, w, pct, e] = changes[k], old = held[w];
      if (old) old[0].splice(place(old[0], old[1]), 1);
      const list = !(e > 0) ? null : pct >= 1 ? whales : pct >= fishMin ? mids : null;
      held[w] = list ? [list, e] : null;
      if (list) list.splice(place(list, e), 0, e);
      sec = at;
    }
    const a = whales.length >= 3 ? round(median(whales), 6) : 0, b = whales.length >= 3 ? round(median(mids), 6) : 0;
    if (a !== med || b !== mid) { out.push([sec, a, b]); med = a; mid = b; }
  }
  return out;
}
