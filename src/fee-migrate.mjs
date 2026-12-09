// Перенос уже посчитанных позиций токена на ставку комиссии хука без чтения цепи (src/fee.mjs).
//
// Точно масштабируются цены партий (вход ÷ (1 − f)) и цены сделок (покупка ÷ (1 − f), продажа × (1 − f)).
// Реализованная прибыль хранится одной суммой R = выручка − себестоимость проданного. Из списка сделок известна выручка P (по ценам до
// комиссии), значит, себестоимость C = P − R, и новая прибыль R' = P·(1 − f) − C/(1 − f). Это точно, если список сделок полный (ntr не
// больше его длины), нет продаж партий без цены (unk = 0) и кошелёк не торговал на кривой запуска. Иначе результат — оценка, такие
// кошельки считаются и отдаются в stats.estimated.
//
// Сделки и партии до конца кривой (curveEndMs) комиссии не несли и остаются как есть.

const EPS = 1e-9;
const num = (x) => (x == null ? null : +Number(x).toPrecision(10));

/**
 * rows — строки хранилища (loadPositions): lots, trades — JSON-строки. Возвращает строки в форме exportRows (их принимает saveState)
 * и счётчики: total, changed, estimated (кошельки с приближённой прибылью).
 */
export function migratePositions(rows, { f, curveEndMs = 0, hasCurve = false }) {
  const stats = { total: rows.length, changed: 0, estimated: 0, exact: 0 };
  const k = 1 / (1 - f), poolSince = curveEndMs;
  const out = rows.map((r) => {
    const lots0 = JSON.parse(r.lots || "[]"), trades0 = JSON.parse(r.trades || "[]");
    let curveTouch = false;
    const lots = lots0.map(([amt, px, at, inh]) => {
      const t = Date.parse(at), pool = t >= poolSince;
      if (px && !pool) curveTouch = true;
      return { amt, px: px && pool ? num(px * k) : px, at: new Date(at), inherited: !!inh };
    });
    // выручка по сделкам-продажам на пуле до масштабирования цен
    let P = 0, sold = 0;
    const trades = trades0.map(([sec, code, tokens, px, peer]) => {
      const pool = sec * 1000 >= poolSince;
      if (!pool && (code === 1 || code === 2) && px) curveTouch = true;
      if (code === 2 && px && pool) { P += tokens * px; sold += tokens; }
      if (px && pool && code === 1) px = +(px * k).toPrecision(8);
      else if (px && pool && code === 2) px = +(px * (1 - f)).toPrecision(8);
      return [sec, code, tokens, px, peer];
    });
    const complete = (r.ntr ?? trades0.length) <= trades0.length;
    const unk = r.realized_unknown ?? 0;
    let Pp = complete ? P : trades0.length ? P * ((r.ntr ?? trades0.length) / trades0.length) : 0;
    if (unk > EPS && sold > EPS) Pp = Math.max(0, Pp - unk * (P / sold)); // продажи партий без цены в выручку не входят
    let realized = r.realized_usd, exact = complete && unk <= 1e-6 && !(hasCurve && curveTouch);
    if (Pp > 0 || realized !== 0) {
      let C = Pp - r.realized_usd;
      if (C < 0) { C = 0; exact = false; }
      realized = Pp * (1 - f) - C * k;
    }
    exact ? stats.exact++ : stats.estimated++;
    const priced = lots.filter((l) => l.px && l.amt > EPS), pAmt = priced.reduce((s, l) => s + l.amt, 0), cost = priced.reduce((s, l) => s + l.amt * l.px, 0);
    stats.changed++;
    return {
      wallet: r.wallet, balance: r.balance, remaining: r.remaining, priced_amount: pAmt, unpriced_amount: r.remaining - pAmt, cost_usd: cost,
      entry_usd: pAmt > EPS ? cost / pAmt : null, entry_at: r.entry_at ? new Date(r.entry_at) : null, realized_usd: realized, realized_unknown: unk,
      peak: r.peak, buys: r.buys, acts: JSON.parse(r.acts || "[]"), trades, ntr: r.ntr, status: r.status, lots,
    };
  });
  return { rows: out, stats };
}

/** Часы блоков по якорям из файла (src/stream.mjs blockClock без обращения к цепи): блок → мс. */
export function offlineClock(anchors) {
  const a = [...anchors].sort((x, y) => x[0] - y[0]);
  return (block) => {
    let lo = 0, hi = a.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m][0] <= block) lo = m; else hi = m; }
    const [b0, t0] = a[lo], [b1, t1] = a[hi];
    return (t0 + ((t1 - t0) * (block - b0)) / (b1 - b0)) * 1000;
  };
}

/**
 * Переносит токен с нулевой ставки на замеренную одной транзакцией (строки и feeApplied). Не трогает токен, у которого уже учтена какая-то
 * ставка, и токен с кривой без границы кривой: без неё сделки кривой получили бы комиссию. clockMs(block) — время блока в мс.
 * Возвращает stats или null, если переносить не стали.
 */
export async function migrateTokenToFee(store, t, { f, cursor, clockMs, log = () => {} }) {
  if (!(f > 0) || cursor == null) return null;
  if ((await store.getMeta(t.address, "feeApplied")) ?? 0) return null;
  const hasCurve = !!t.curve;
  if (hasCurve && !Array.isArray(t.curveRange)) return null;
  const { rows, stats } = migratePositions(await store.loadPositions(t.address), { f, curveEndMs: hasCurve ? clockMs(t.curveRange[1]) : 0, hasCurve });
  const was = await store.cursorAt(t.address), at = was ? new Date(was).toISOString() : new Date().toISOString();
  await store.saveState(t, { rows, block: cursor, links: new Map(), meta: { feeApplied: f }, at });
  log(JSON.stringify({ feeMigrated: t.key, fee: f, ...stats }));
  return stats;
}
