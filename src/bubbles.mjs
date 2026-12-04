// Пузыри: кластеры связанных кошельков внутри одного токена.
// Кластер — связная компонента графа переводов вне пула; хабы (контракты запуска, раздачи) в граф не входят.
// Наблюдение о переводах и сделках, а не вывод о владельце. Сеть и база не нужны.
import { positionResult, MIN_INVESTED_USD } from "./return-pct.mjs";
import { DUST, FISH_MIN } from "./changes.mjs";

export const BUBBLE_RULE = {
  hub: 20,             // контрагент с большим числом собственных связей — хаб, в кластеры не склеивает
  minEdge: FISH_MIN,   // связь слабее этой доли эмиссии (0,05 %, размер «рыбы») переводом не считается: на реальных токенах ниже — пыль
  relayPool: 0.2,      // из пула пришло меньше этой доли входящего — кошелёк транзитный
  minShare: FISH_MIN,  // кластер или одиночка меньше этой доли эмиссии (по пику) в ответ не идёт
  maxSingles: 100,     // одиночек без связей в ответ идёт не больше, самые прибыльные; кластеры из двух и более кошельков — все
};

/** Сколько адресов клиента (свои и помеченные кошельки) сервер принимает за раз. */
export const BUBBLE_KEEP_MAX = 100;

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s || "[]") : s ?? []; } catch { return []; } };

/** Потоки кошелька по сохранённым операциям: куплено в пуле, получено и отправлено переводом, продано в пул. */
export function flowsOf(trades) {
  const f = { bought: 0, sold: 0, recv: 0, sent: 0, firstBuy: null, lastSell: null };
  for (const [sec, code, tokens] of trades) {
    if (code === 1) { f.bought += tokens; if (f.firstBuy == null || sec < f.firstBuy) f.firstBuy = sec; }
    else if (code === 2) { f.sold += tokens; if (f.lastSell == null || sec > f.lastSell) f.lastSell = sec; }
    else if (code === 3) f.recv += tokens;
    else if (code === 4) f.sent += tokens;
  }
  return f;
}

/** Пик суммарного остатка кошельков кластера, токены: внутренние переводы взаимно гасятся, поэтому транзит не считается дважды. */
export function clusterPeak(tradesList) {
  const ev = [];
  for (const trades of tradesList) for (const [sec, code, tokens] of trades) {
    if (code === 1 || code === 3) ev.push([sec, tokens]);
    else if (code === 2 || code === 4) ev.push([sec, -tokens]);
  }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]); // в одну секунду сначала уходы: перевод между своими не удваивает пик
  let cur = 0, peak = 0;
  for (const [, d] of ev) { cur += d; if (cur > peak) peak = cur; }
  return peak;
}

/** Роль по поведению: relay — токены пришли в основном переводом; exited — остатка нет; иначе holder. Круг по умолчанию — «купил в пуле». */
export function roleOf(flows, remaining, rule = BUBBLE_RULE) {
  const inflow = flows.bought + flows.recv;
  if (flows.recv > 0 && inflow > 0 && flows.bought / inflow < rule.relayPool) return "relay";
  return remaining > DUST ? "holder" : "exited";
}

function makeFind() {
  const parent = new Map();
  const find = (x) => {
    let r = x;
    while ((parent.get(r) ?? r) !== r) r = parent.get(r);
    for (let c = x; c !== r; ) { const n = parent.get(c); parent.set(c, r); c = n; }
    return r;
  };
  return { find, union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb); } };
}

/**
 * rows — строки позиций токена; links — Map «src|dst» → [токены, n, first, last]; supply — эмиссия; px — курс сейчас или null.
 * skip(wallet) — служебные адреса (сжигание, контракт запуска): в кластеры не входят.
 * pin — Map «кошелёк → dev | early»: такие кошельки и их кластеры идут в ответ всегда, как помеченные, но не считаются помеченными.
 * keep — адреса, которые просил клиент (свои и помеченные кошельки): их кластеры идут в ответ всегда (без порога доли и обрезки одиночек),
 * кошельки помечены labeled, у кластера labeled — сколько таких кошельков в нём. Кто из них свой, а кто с меткой, знает только клиент.
 * Возвращает { clusters, hubs, singlesTotal } — кластеры по убыванию прибыли; singlesTotal — сколько одиночек было до обрезки.
 */
export function buildBubbles({ rows, links, supply, px, skip = () => false, keep = new Set(), pin = new Map(), rule = BUBBLE_RULE }) {
  const byWallet = new Map();
  for (const r of rows) if (!skip(r.wallet)) byWallet.set(r.wallet, r);

  // степень по всему графу, как в bayView: хабом считается и тот, кого нет среди позиций
  const nbr = new Map();
  for (const k of links.keys()) {
    const [s, d] = k.split("|");
    if (s === d) continue;
    (nbr.get(s) ?? nbr.set(s, new Set()).get(s)).add(d);
    (nbr.get(d) ?? nbr.set(d, new Set()).get(d)).add(s);
  }
  const hubs = new Set([...nbr].filter(([, set]) => set.size > rule.hub).map(([w]) => w));

  const uf = makeFind(), edges = [];
  for (const [k, [tokens]] of links) {
    const [s, d] = k.split("|");
    if (s === d || hubs.has(s) || hubs.has(d) || !byWallet.has(s) || !byWallet.has(d) || tokens < supply * rule.minEdge) continue;
    uf.union(s, d);
    edges.push([s, d, tokens]);
  }

  const comps = new Map();
  for (const w of byWallet.keys()) (comps.get(uf.find(w)) ?? comps.set(uf.find(w), []).get(uf.find(w))).push(w);
  const edgesOf = new Map();
  for (const e of edges) (edgesOf.get(uf.find(e[0])) ?? edgesOf.set(uf.find(e[0]), []).get(uf.find(e[0]))).push(e);

  const clusters = [];
  for (const [id, members] of comps) {
    const tradesList = [];
    const wallets = members.map((w) => {
      const r = byWallet.get(w), trades = parse(r.trades), flows = flowsOf(trades), res = positionResult(r, px);
      tradesList.push(trades);
      const remaining = num(r.remaining), peak = Math.max(num(r.peak), remaining);
      return { wallet: w, sharePct: (remaining / supply) * 100, peakPct: (peak / supply) * 100, role: roleOf(flows, remaining, rule),
        invested: res.invested, realized: res.realized, open: res.open, pnl: res.realized + res.open, approx: res.approx,
        labeled: keep.has(w), launch: pin.get(w) ?? null, bought: flows.bought, sold: flows.sold, recv: flows.recv, sent: flows.sent, firstBuy: flows.firstBuy, lastSell: flows.lastSell };
    }).sort((a, b) => b.peakPct - a.peakPct || (a.wallet < b.wallet ? -1 : 1));
    const sum = (f) => wallets.reduce((s, w) => s + f(w), 0);
    /* пик кластера — по бегущей сумме, а не по сумме пиков кошельков; операции могли быть усечены, поэтому не ниже нынешнего остатка */
    const peakPct = Math.max((clusterPeak(tradesList) / supply) * 100, sum((w) => w.sharePct));
    const labeled = wallets.filter((w) => w.labeled).length;
    const launch = wallets.some((w) => w.launch);
    if (!labeled && !launch && peakPct < rule.minShare * 100) continue;
    const invested = sum((w) => w.invested), realized = sum((w) => w.realized), open = sum((w) => w.open);
    const buys = wallets.map((w) => w.firstBuy).filter((x) => x != null), sells = wallets.map((w) => w.lastSell).filter((x) => x != null);
    clusters.push({
      id, labeled, launch: launch ? (wallets.some((w) => w.launch === "dev") ? "dev" : "early") : null, size: wallets.length, sharePct: sum((w) => w.sharePct), peakPct, invested, realized, open, pnl: realized + open,
      ret: invested >= MIN_INVESTED_USD ? ((realized + open) / invested) * 100 : null, approx: wallets.some((w) => w.approx),
      firstBuy: buys.length ? Math.min(...buys) : null, lastSell: sells.length ? Math.max(...sells) : null,
      wallets, edges: (edgesOf.get(id) ?? []).sort((a, b) => b[2] - a[2]),
    });
  }
  clusters.sort((a, b) => b.pnl - a.pnl || b.peakPct - a.peakPct || (a.id < b.id ? -1 : 1));
  let singles = 0;
  const kept = clusters.filter((c) => c.size > 1 || c.labeled || c.launch || ++singles <= rule.maxSingles);
  return { clusters: kept, hubs: hubs.size, singlesTotal: singles };
}
