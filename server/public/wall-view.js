// «Стена китов» как картинка: слева рынок сейчас, посередине лесенка (серая линия на каждого кита от 1 % эмиссии, сверху вошли дороже,
// жёлтая медиана китов, фиолетовая медиана средних, точка рынка, синяя линия ваш вход), справа медиана китов.
// Одна и та же сборка для плашки Залива (bay-app.js) и таблицы Longs (longs-app.js); числа считает wall.js, стили лежат в wall.css.
import { wallOf, ladderRows, slotOf, levelsOf, wallTitle } from "/wall.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * whales — [{ e, pct }]; rate — цена сейчас, mine — ваш средний вход, medianW и medianM — медианы китов и средних;
 * fmtE — вид цены на плашке (в Заливе по умолчанию капитализация: «$437.77 K»); pctFmt — вид доли; fishMin — порог средних для подписи.
 * Возвращает null, если китов меньше трёх, иначе { w, parts, title, text, levels }: parts — три блока (рынок, лесенка, медиана) для плашки.
 */
export function wallFace({ whales, rate, mine, medianW, medianM, fmtE, pctFmt, fishMin }) {
  const w = wallOf(whales, { rate, mine, medianW, medianM });
  if (!w) return null;
  const rows = ladderRows(whales, mine), step = Math.max(2, Math.min(5, Math.floor(40 / (rows.length + 1)))), lw = step >= 4 ? 2 : 1; /* шаг целый: линии не сливаются */
  const ladder = el("div", "lm-wl"); ladder.style.height = Math.round((rows.length + 1) * step) + "px"; ladder.setAttribute("aria-hidden", "true");
  const line = (top, h, cls) => { const i = el("i", cls); i.style.top = top + "px"; i.style.height = h + "px"; ladder.appendChild(i); };
  rows.forEach((x, i) => line(Math.round(i * step + step / 2 - lw / 2), x.me ? Math.max(lw, 2) : lw, x.me ? "me" : ""));
  if (w.medianW > 0) line(slotOf(rows, w.medianW) * step - 1, 2, "med");
  if (w.medianM > 0) line(slotOf(rows, w.medianM) * step - 1, 2, "mid");
  if (w.rate > 0) { const d = el("b"); d.style.top = slotOf(rows, w.rate) * step - 3 + "px"; ladder.appendChild(d); }
  const levels = levelsOf(w, fmtE, fishMin), title = wallTitle(w, pctFmt);
  const text = title + "\n" + levels.map((l) => l.label + " " + l.value + " · " + l.note).join("\n");
  /* значения по бокам зебры на высоте своих линий: слева рынок сейчас, справа медиана китов; «$» и единица мелкие и чёрные */
  const lh = (rows.length + 1) * step, side = (cls, price) => {
    if (!(price > 0)) return null;
    const m = /^(\$?)\s*(.*?\d)\s*(\D*)$/.exec(String(fmtE(price)).trim()), box = el("div", "lm-wl-side " + cls), t = el("span");
    box.style.height = Math.round(lh) + "px"; box.setAttribute("aria-hidden", "true");
    t.style.marginTop = Math.round(Math.min(Math.max(slotOf(rows, price) * step - 9, 0), Math.max(lh - 30, 0))) + "px"; /* цифры центром на своей линии, мелкая строка под ними */
    if (m) { const sub = el("span", "sub"); sub.append(...[m[1] && el("span", "d", m[1]), m[3] && el("span", "u", m[3])].filter(Boolean)); t.append(el("span", "n", m[2]), sub); } else t.append(el("span", "n", String(fmtE(price))));
    box.appendChild(t); return box;
  };
  return { w, parts: [side("l", w.rate), ladder, side("r", w.medianW)].filter(Boolean), title, text, levels };
}
