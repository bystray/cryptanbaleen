// «Стена китов» как картинка: слева рынок сейчас, посередине лесенка (серая линия на каждого кита от 1 % эмиссии, сверху вошли дороже,
// жёлтая медиана китов, фиолетовая медиана средних, точка рынка, синяя линия ваш вход), справа медиана китов.
// Одна и та же сборка для плашки Залива (bay-app.js) и таблицы Longs (longs-app.js); числа считает wall.js, стили лежат в wall.css.
import { wallOf, ladderRows, slotOf, levelsOf, wallTitle, faceNumbers, expandedNumbers, spread, belowOf, marketTimes } from "/wall.js";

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

const SVG = "http://www.w3.org/2000/svg";

/**
 * Развёрнутая стена Залива: тот же элемент во весь доступный экран. Сверх плашки — входы самого дорогого (сверху) и самого дешёвого
 * (снизу) кита и медиана средних; разница медиан стоит между ними со скобкой. data — аргументы wallFace. Закрывается нажатием или Esc.
 */
export function wallExpand(data, { onClose } = {}) {
  wallZoomOff();
  const { whales, rate, mine, medianW, medianM, fmtE, pctFmt, fishMin } = data;
  const w = wallOf(whales, { rate, mine, medianW, medianM });
  if (!w) return null;
  const veil = el("div", "lm-wall-zoom"), big = el("div", "lm-wall-big");
  big.tabIndex = -1; big.setAttribute("role", "dialog"); big.setAttribute("aria-label", wallTitle(w, pctFmt) + ". " + levelsOf(w, fmtE, fishMin).map((l) => l.label + " " + l.value).join(". "));
  const rows = ladderRows(whales, mine), num = expandedNumbers(w, whales, fmtE);
  const draw = () => {
    const vw = document.documentElement.clientWidth, W = Math.min(680, vw - 16), H = Math.min(520, window.innerHeight - 16);
    const small = W < 480, fs = small ? 18 : 28, gap = fs + 6;
    /* поля по бокам — по самому длинному числу своей стороны (с индексом), чтобы оно не упиралось в край */
    const room = (...list) => Math.round(Math.max(...list.map((v) => String(v ?? "").length)) * fs * 0.6) + (small ? 34 : 50);
    const x1 = room(num.mkt, num.me), x2 = W - room(num.mid, num.med, num.delta), T = fs + 26, step = (H - T * 2) / rows.length, lh = Math.max(1, Math.min(3, step / 4));
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("aria-hidden", "true");
    const add = (tag, attrs, parent = svg) => { const n = document.createElementNS(SVG, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent.appendChild(n); return n; };
    const at = (p) => T + slotOf(rows, p) * step;
    const bar = (y, h, cls) => add("rect", { x: x1, y: y - h / 2, width: x2 - x1, height: h, class: cls });
    const text = (x, y, value, cls, anchor, price, size = fs) => {
      const t = add("text", { x, y: y + size * 0.35, class: cls, "text-anchor": anchor, "font-size": size });
      t.textContent = value;
      if (price != null) add("tspan", { class: "i", dy: -size * 0.4, "font-size": small ? 10 : 13 }, t).textContent = String(belowOf(whales, price));
    };
    rows.forEach((x, i) => bar(T + (i + 0.5) * step, x.me ? Math.max(3, lh) : lh, x.me ? "me" : "w"));
    if (w.medianW > 0) bar(at(w.medianW), 4, "med");
    if (w.medianM > 0) bar(at(w.medianM), 4, "mid");
    if (w.rate > 0) add("circle", { cx: (x1 + x2) / 2, cy: at(w.rate), r: small ? 6 : 9, class: "dot" });
    /* подписи одной стороны по убыванию цены, чтобы не наезжали друг на друга */
    const column = (list, x, anchor) => {
      const tops = spread(list.map((o) => o.y), gap, H - T);
      list.forEach((o, i) => text(x, tops[i], o.value, o.cls, anchor, o.price, o.size));
    };
    const times = marketTimes(w.rate, w.medianM, whales);
    const left = [
      num.mkt != null && { cls: "mkt", value: num.mkt, price: w.rate, y: at(w.rate) },
      num.me != null && { cls: "me", value: num.me, price: w.mine, y: T + (rows.findIndex((x) => x.me) + 0.5) * step },
    ].filter(Boolean).sort((a, b) => b.price - a.price);
    const m = left.findIndex((o) => o.cls === "mkt");
    if (times && m >= 0) left.splice(m + 1, 0, { cls: "times", value: times, price: null, y: left[m].y + gap, size: fs * 0.75 });
    column(left, x1 - 14, "end");
    const right = [
      num.mid != null && { cls: "mid", value: num.mid, price: w.medianM, y: at(w.medianM) },
      num.med != null && { cls: "med", value: num.med, price: w.medianW, y: at(w.medianW) },
    ].filter(Boolean).sort((a, b) => b.price - a.price);
    if (right.length === 2 && num.delta != null) {
      const a = right[0].y, b = right[1].y;
      add("path", { d: "M" + (x2 + 3) + " " + a + "h6V" + b + "h-6", class: "br" });
      right.splice(1, 0, { cls: "delta", value: num.delta, price: null, y: (a + b) / 2, size: fs * 0.8 });
    }
    column(right, x2 + 16, "start");
    if (num.top != null) text((x1 + x2) / 2, fs * 0.9, num.top, "edge", "middle", null, fs * 0.85);
    if (num.bottom != null) text((x1 + x2) / 2, H - fs * 0.9, num.bottom, "edge", "middle", null, fs * 0.85);
    if (num.unit) text(16, H - fs * 0.9, num.unit, "edge", "start", null, small ? 13 : 18);
    text(W - 16, H - fs * 0.9, String(w.n), "edge", "end", null, small ? 13 : 18);
    text(W - 16, fs * 0.9, "✕", "i", "end", null, small ? 16 : 18);
    big.replaceChildren(svg);
  };
  draw();
  veil.appendChild(big); document.body.appendChild(veil);
  const resize = () => { if (veil.isConnected) draw(); else window.removeEventListener("resize", resize); };
  window.addEventListener("resize", resize);
  const close = () => { wallZoomOff(); window.removeEventListener("resize", resize); onClose?.(); };
  veil.onclick = close;
  veil.onkeydown = (e) => { if (e.key === "Escape") close(); };
  big.focus({ preventScroll: true });
  return big;
}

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
