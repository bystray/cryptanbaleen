// «Стена китов» как картинка: слева рынок сейчас, посередине лесенка (серая линия на каждого кита от 1 % эмиссии, сверху вошли дороже,
// жёлтая медиана китов, фиолетовая медиана средних, точка рынка, синяя линия ваш вход), справа медиана китов.
// Одна и та же сборка для плашки Залива (bay-app.js) и таблицы Longs (longs-app.js); числа считает wall.js, стили лежат в wall.css.
import { wallOf, ladderRows, slotOf, levelsOf, wallTitle, faceNumbers, spread, belowOf, marketTimes } from "/wall.js";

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
  const times = marketTimes(w.rate, w.medianM, whales);
  /* с «×N» точка выходит за квадрат: постоянный отрыв над верхней чертой, высота элемента не меняется */
  if (times) ladder.classList.add("out");
  if (w.rate > 0) { const d = el("b"); d.style.top = (times ? -8 : slotOf(rows, w.rate) * step - 3) + "px"; ladder.appendChild(d); }
  const levels = levelsOf(w, fmtE, fishMin), title = wallTitle(w, pctFmt);
  const text = title + "\n" + levels.map((l) => l.label + " " + l.value + " · " + l.note).join("\n");
  /* по бокам зебры цифры на высоте своих линий: слева рынок (чёрный) и ваш вход (синий), справа медиана китов и под ней
     разница с медианой средних (фиолетовая); под рынком, когда он выше
     медианы средних, а она наверху стены, — во сколько раз (фиолетовое «×1.2»); единица одна на всё, в левом нижнем углу, всего китов — в правом нижнем.
     Мелкий индекс у цифры — номер кита на этом уровне при счёте снизу вверх */
  const lh = Math.round((rows.length + 1) * step), H = Math.max(lh, times && w.mine > 0 ? 66 : 48), off = (H - lh) / 2;
  const num = faceNumbers(w, fmtE), at = (y) => off + y - 9;
  const side = (cls, list, max) => {
    const box = el("div", "lm-wl-side " + cls), tops = spread(list.map((x) => x.top), 18, max);
    box.style.height = H + "px"; box.setAttribute("aria-hidden", "true");
    let end = 0;
    list.forEach((x, i) => { const n = el("span", "n " + x.cls, x.text); if (x.price != null) n.appendChild(el("sup", "i", String(belowOf(whales, x.price)))); const top = Math.round(tops[i]); n.style.marginTop = top - end + "px"; end = top + 17; box.appendChild(n); });
    return box;
  };
  const left = [
    num.mkt != null && { cls: "mkt", text: num.mkt, price: w.rate, top: at(slotOf(rows, w.rate) * step) },
    num.me != null && { cls: "me", text: num.me, price: w.mine, top: at(rows.findIndex((x) => x.me) * step + step / 2) },
  ].filter(Boolean).sort((a, b) => b.price - a.price);
  const mktAt = left.findIndex((x) => x.cls === "mkt");
  if (times && mktAt >= 0) left.splice(mktAt + 1, 0, { cls: "times", text: times, price: null, top: left[mktAt].top + 18 }); /* без индекса: это не уровень на стене */
  const l = side("l", left, H - 29); /* снизу остаётся место под единицу */
  if (num.unit) l.appendChild(el("span", "u", num.unit));
  const right = [];
  if (num.med != null) {
    const top = at(slotOf(rows, w.medianW) * step);
    right.push({ cls: "med", text: num.med, price: w.medianW, top });
    if (num.delta != null) right.push({ cls: "delta", text: num.delta, price: w.medianM, top: top + 18 }); /* индекс — место самой медианы средних */
  }
  const r = side("r", right, H - 17);
  r.appendChild(el("span", "all", String(w.n)));
  return { w, parts: [l, ladder, r], title, text, levels };
}

export function wallZoomOff() { document.querySelector(".lm-wall-zoom")?.remove(); }

/**
 * Увеличенная копия элемента со стеной (до двух раз) поверх страницы. Копия лежит в body: прокручиваемые блоки обрезали бы её.
 * По нажатию — с затемнением, закрывается нажатием где угодно или Esc (onClose). hover — по наведению мыши: по центру над
 * оригиналом, без затемнения и не перехватывает мышь, убирает вызывающий. head — подпись над копией (в Longs — тикер и название), foot — строка под ней (только вместе с head).
 */
export function wallZoom(source, { onClose, hover = false, head, foot } = {}) {
  wallZoomOff();
  const veil = el("div", hover ? "lm-wall-zoom hover" : "lm-wall-zoom"), copy = source.cloneNode(true), big = head ? el("div", "lm-wall-card") : copy, from = source.getBoundingClientRect();
  if (head) big.append(head, copy, ...(foot ? [foot] : []));
  copy.removeAttribute("title"); /* подсказка закрывала бы увеличенную копию */
  big.classList.add("big"); big.style.font = getComputedStyle(source).font;
  veil.appendChild(big); document.body.appendChild(veil);
  const w = big.offsetWidth, h = big.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
  const k = Math.max(1, Math.min(2, (vw - 16) / w)), fit = (at, size, max) => Math.round(Math.max(8, Math.min(at, max - 8 - size)));
  const x = hover ? from.left + from.width / 2 - (w * k) / 2 : from.left, y = hover ? from.top + from.height / 2 - (h * k) / 2 : from.top;
  big.style.left = fit(x, w * k, vw) + "px"; big.style.top = fit(y, h * k, vh) + "px"; big.style.transform = "scale(" + k + ")";
  if (!hover) {
    const close = () => { wallZoomOff(); onClose?.(); };
    veil.onclick = close;
    veil.onkeydown = (e) => { if (e.key === "Escape") close(); };
    big.focus({ preventScroll: true });
  }
  return big;
}
