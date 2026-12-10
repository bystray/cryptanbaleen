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
