// Страница истории стены китов: вычисления без DOM (проверяются тестами). Данные — /api/admin/history.

export const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Состояние кошелька на момент sec: [доля %, вход|0] после последнего изменения не позже sec. */
export function stateAt(points, sec) {
  let lo = 0, hi = points.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (points[m][0] <= sec) lo = m + 1; else hi = m; }
  return lo ? [points[lo - 1][1], points[lo - 1][2]] : null;
}

/**
 * Что получает элемент из состояний кошельков: киты (от 1 % эмиссии, с ценой входа), медиана китов и средних (от fishMin до 1 %).
 * excluded — номера кошельков, помеченных «Exchange or service».
 */
export function wallInputs(states, { excluded = new Set(), fishMin = 0.05 } = {}) {
  const whales = [], mids = [];
  states.forEach((s, i) => {
    if (!s || excluded.has(i)) return;
    const [pct, e] = s;
    if (!(e > 0)) return;
    if (pct >= 1) whales.push({ e, pct });
    else if (pct >= fishMin) mids.push(e);
  });
  return { whales, medianW: median(whales.map((w) => w.e)), medianM: median(mids) };
}

/** Состояния всех кошельков на момент ms; с priceAt и позже — сохранённые позиции, то есть ровно то, что показывает Залив. */
export function statesAt(data, ms) {
  if (data.priceAt != null && ms >= data.priceAt) return data.current;
  const sec = Math.floor(ms / 1000);
  return data.points.map((p) => stateAt(p, sec));
}

/**
 * Свечи [мс, o, h, l, c] по корзинам tf от from до to включительно. Корзина без сделок стоит на прошлом закрытии,
 * открытие — прошлое закрытие, как на графике Залива. До первой сделки корзин нет.
 */
export function bucketCandles(source, tf, from, to) {
  const out = [];
  let i = 0, prev = null;
  const start = Math.floor(from / tf) * tf;
  while (i < source.length && source[i][0] < start) prev = source[i++][4];
  for (let t = start; t <= to; t += tf) {
    let c = null;
    while (i < source.length && source[i][0] < t + tf) {
      const [, o, h, l, cl] = source[i++];
      if (!c) c = [t, prev ?? o, Math.max(h, prev ?? h), Math.min(l, prev ?? l), cl];
      else { c[2] = Math.max(c[2], h); c[3] = Math.min(c[3], l); c[4] = cl; }
    }
    if (!c && prev != null) c = [t, prev, prev, prev, prev];
    if (c) { out.push(c); prev = c[4]; }
  }
  return out;
}

/**
 * Метки пользователя на графике в ссылке: «секунды в base36 + b (купить) или s (продать)», после ~ заметка; через запятую.
 * Момент метки — тот, на который элемент показывал стену (конец свечи).
 * У предложенной точки после b/s может стоять ответ: y — принята, n — отклонена; её заметка — объяснение, почему она выбрана.
 */
export const encodeMarks = (marks) => marks.map((m) => Math.floor(m.t / 1000).toString(36) + m.k + (m.v || "") + (m.n ? "~" + encodeURIComponent(m.n) : "")).join(",");

export function decodeMarks(text) {
  const out = [];
  for (const part of String(text || "").split(",")) {
    const m = /^([0-9a-z]+?)([bs])([yn])?(?:~(.*))?$/.exec(part);
    if (!m) continue;
    const t = parseInt(m[1], 36) * 1000;
    let n = "";
    try { n = m[4] ? decodeURIComponent(m[4]) : ""; } catch { n = m[4]; }
    if (t > 0) out.push({ t, k: m[2], n, ...(m[3] ? { v: m[3] } : {}) });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Группа каждого державшего на момент ms (0 — не держит, 1 мелкий, 2 средний, 3 кит); с priceAt и позже — по сохранённым остаткам. */
export function holdersAt(data, ms) {
  const h = data.holders;
  if (data.priceAt != null && ms >= data.priceAt) return h.now;
  const sec = Math.floor(ms / 1000);
  return h.g.map((list) => {
    let lo = 0, hi = list.length >> 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m * 2] <= sec) lo = m + 1; else hi = m; }
    return lo ? list[lo * 2 - 1] : 0;
  });
}

const NONE = 1e-4; // доля, %, ниже которой остаток считается нулевым (следы деления после полной продажи)

/**
 * Сделки китов (3) и средних (2) за length мс до момента ms включительно: всего, покупок, продаж и сколько кошельков.
 * deals — ряд [сек, группа, ±1, номер кошелька, …] по времени; excluded — номера кошельков «Exchange or service».
 */
export function tradeCounts(deals, ms, length, excluded = new Set()) {
  const out = {};
  for (const g of [2, 3]) out[g] = { n: 0, buy: 0, sell: 0, wallets: new Set() };
  let lo = 0, hi = deals.length / 4;
  while (lo < hi) { const m = (lo + hi) >> 1; if (deals[m * 4] * 1000 <= ms - length) lo = m + 1; else hi = m; }
  for (let i = lo * 4; i < deals.length && deals[i] * 1000 <= ms; i += 4) {
    if (excluded.has(deals[i + 3])) continue;
    const c = out[deals[i + 1]];
    c.n++; c[deals[i + 2] > 0 ? "buy" : "sell"]++; c.wallets.add(deals[i + 3]);
  }
  for (const g of [2, 3]) out[g].wallets = out[g].wallets.size;
  return out;
}

const CALM = { share: 0.85, past: 72, gap: 7 * 24 * 3_600_000 };
/**
 * «Штиль» по часам: сделок китов и средних за сутки не больше половины обычного (медиана прежних часов этого токена,
 * нужно хотя бы 72). «Под китами» — ещё и не меньше 85 % китов вошли выше цены закрытия часа. В будущее не заглядывает.
 * quiet — все часы штиля, hours — из них под китами (мс, конец часа); quietMarks и marks — начала: первый такой час
 * не раньше недели после прошлой пометки того же вида.
 */
export function calmBelow(data, excluded = new Set()) {
  const quiet = [], quietMarks = [], hours = [], marks = [], past = [];
  const mark = (list, starts, ms) => { list.push(ms); if (ms - (starts.at(-1) ?? -Infinity) >= CALM.gap) starts.push(ms); };
  for (const candle of data.hours) {
    const ms = candle[0] + 3_600_000, price = candle[4];
    const c = tradeCounts(data.deals ?? [], ms, 24 * 3_600_000, excluded), trades = c[2].n + c[3].n;
    const usual = past.length >= CALM.past ? past[past.length >> 1] : null;
    let lo = 0, hi = past.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (past[m] < trades) lo = m + 1; else hi = m; }
    past.splice(lo, 0, trades);
    if (usual == null || trades > usual / 2) continue;
    mark(quiet, quietMarks, ms);
    const { whales } = wallInputs(statesAt(data, ms - 1), { excluded, fishMin: data.fishMinPct });
    if (whales.length < 3 || whales.filter((w) => w.e > price).length / whales.length < CALM.share) continue;
    mark(hours, marks, ms);
  }
  return { quiet, quietMarks, hours, marks };
}

/** Что с кошельком на момент ms: ещё не входил, держит (pct — доля в %, если известна) или уже вышел (at — когда). */
export function walletAt(timeline, ms, latest = false) {
  const span = latest ? (timeline.held ? timeline.spans.at(-1) : null) : timeline.spans.find((s) => (s.from ?? 0) <= ms && (s.to == null || ms < s.to));
  if (span) return { state: "holds", pct: latest ? timeline.now : timeline.segments.find((s) => (s.a ?? 0) <= ms && ms < s.b)?.pct ?? null };
  const left = timeline.spans.findLast((s) => s.to != null && (latest || s.to <= ms));
  return left ? { state: "exited", at: left.to } : { state: "before" };
}

/**
 * Когда кошелёк вошёл, когда вышел и держит ли сейчас. w — номер в data.holders.
 * Вход и выход берутся из ряда групп (видит и самые мелкие остатки, как Залив); доли и их изменения — из ряда
 * data.points, который есть только у доходивших до fishMin: у остальных pct = null и отмечаются только вход и выход.
 * spans: [{ from, to, days }] в мс; from = null — держал ещё до начала данных, to = null — держит сейчас.
 * segments: [{ a, b, pct }] — куски полос по доле.
 */
export function walletTimeline(data, w, end) {
  const list = data.holders.g[w], held = data.holders.now[w] > 0, spans = [];
  let open;
  for (let i = 0; i < list.length; i += 2) {
    const t = list[i] * 1000;
    if (list[i + 1] > 0) { if (open === undefined) open = t || null; }
    else if (open !== undefined) { spans.push({ from: open, to: t }); open = undefined; }
  }
  /* сохранённый остаток главнее восстановленного по сделкам */
  if (held) {
    if (open === undefined) open = spans.length ? spans.pop().from : null;
    spans.push({ from: open, to: null });
  } else if (open !== undefined) spans.push({ from: open, to: data.priceAt ?? end });

  const i = data.wallets.indexOf(data.holders.w[w]), segments = [];
  if (i < 0) {
    for (const s of spans) {
      segments.push({ a: s.from, b: s.to ?? end, pct: null });
    }
    return { spans, segments, now: null, peak: null, held };
  }
  let peak = 0;
  const points = data.points[i];
  points.forEach(([sec, pct], k) => {
    const is = pct < NONE ? 0 : pct, t = sec * 1000;
    peak = Math.max(peak, is);
    if (is) segments.push({ a: t || null, b: k + 1 < points.length ? points[k + 1][0] * 1000 : end, pct: is });
  });
  const now = held ? data.current[i][0] : 0;
  return { spans, segments, now, peak: Math.max(peak, now), held };
}
