// Сделки своих кошельков на рядах Залива: колонка слева. Ряд — кит со своей ценой входа; сделка встаёт в ряд с ближайшей ценой.

/** Сделка годится для колонки: покупка или продажа с ценой и количеством. */
export const isTrade = (x) => !!x && (x.kind === "buy" || x.kind === "sell") && x.px > 0 && x.tokens > 0;

/**
 * Раскладывает сделки по рядам. entries — цены входа китов сверху вниз (от дорогой к дешёвой).
 * Сделка встаёт в ряд, ближайший по цене (в логарифме: +20 % и −20 % равноудалены). Заметно дешевле самого дешёвого кита
 * (меньше 0,7 его цены) — в нижний ряд «дешевле самого дешёвого кита», если он есть (endRow); без китов все сделки идут туда.
 * Возвращает { rows: [[сделки] на каждый ряд], end: [сделки нижнего ряда] }.
 */
export function placeTrades(entries, trades, { endRow = true } = {}) {
  const rows = entries.map(() => []), end = [];
  const cheapest = entries.length ? entries[entries.length - 1] : null;
  for (const tr of trades) {
    if (!isTrade(tr)) continue;
    if (!entries.length || (endRow && tr.px < cheapest * 0.7)) { end.push(tr); continue; }
    let best = 0, bestD = Infinity;
    for (let i = 0; i < entries.length; i++) {
      const dist = Math.abs(Math.log(tr.px / entries[i]));
      if (dist < bestD) { bestD = dist; best = i; }
    }
    rows[best].push(tr);
  }
  return { rows, end };
}

/** Итоги ряда: на сколько долларов куплено и продано и сколько сделок. */
export function sideTotals(items) {
  const t = { buy: 0, sell: 0, nBuy: 0, nSell: 0 };
  for (const x of items ?? []) {
    const usd = x.tokens * x.px;
    if (x.kind === "buy") { t.buy += usd; t.nBuy++; } else { t.sell += usd; t.nSell++; }
  }
  return t;
}

const when = (ms) => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/* Подсказка со сделками: одна на странице, у чипа не клипуется рядом лежащими ячейками */
let tip = null;
const hideTip = () => { tip?.remove(); tip = null; };
function showTip(chip, head, lines) {
  hideTip();
  tip = document.createElement("div");
  tip.className = "lm-tr-tip";
  tip.setAttribute("role", "tooltip");
  const h = document.createElement("div");
  h.className = "h"; h.textContent = head; tip.appendChild(h);
  for (const cols of lines) {
    const r = document.createElement("div");
    r.className = "r";
    for (const c of cols) { const d = document.createElement("span"); d.textContent = c; r.appendChild(d); }
    tip.appendChild(r);
  }
  document.body.appendChild(tip);
  const cr = chip.getBoundingClientRect(), tr = tip.getBoundingClientRect();
  const below = cr.bottom + 4 + tr.height <= innerHeight - 8;
  tip.style.top = Math.max(8, below ? cr.bottom + 4 : cr.top - 4 - tr.height) + "px";
  tip.style.left = Math.max(8, Math.min(cr.left, innerWidth - tr.width - 8)) + "px";
}
if (typeof document !== "undefined") {
  addEventListener("scroll", hideTip, { passive: true });
  document.addEventListener("pointerdown", (e) => { if (tip && !e.target.closest?.(".lm-tr-chip")) hideTip(); }, true);
}

/**
 * Ячейка колонки: чип покупок (зелёный текст) и чип продаж (красный), фон прозрачный.
 * Первая строка «+4,2M at цена ·», вторая «paid сумма» или «got сумма»; цена средняя по сделкам ряда.
 * Наведение, фокус или касание открывают сделки: дата и время, количество, цена, сумма, кошелёк.
 * fmtUsd, fmtTok, fmtPx, nameOf — форматы страницы.
 */
export function tradeCell(items, { fmtUsd, fmtTok, fmtPx, nameOf }) {
  const cell = document.createElement("div");
  cell.className = "lm-tr-c";
  for (const side of ["buy", "sell"]) {
    const xs = (items ?? []).filter((x) => x.kind === side);
    if (!xs.length) continue;
    const buy = side === "buy", sign = buy ? "+" : "−", verb = buy ? "paid " : "got ";
    const tokens = xs.reduce((a, x) => a + x.tokens, 0), usd = xs.reduce((a, x) => a + x.tokens * x.px, 0);
    const chip = document.createElement("div");
    chip.className = "lm-tr-chip lm-tr-" + side;
    chip.tabIndex = 0;
    const l1 = document.createElement("div"), l2 = document.createElement("div");
    l1.className = "t1"; l1.textContent = sign + fmtTok(tokens) + " at " + fmtPx(usd / tokens) + " ·";
    l2.className = "t2"; l2.textContent = verb + fmtUsd(usd);
    chip.append(l1, l2);
    const open = () => showTip(chip, (buy ? "Bought" : "Sold") + " in this row: " + xs.length,
      [...xs].sort((a, b) => a.t - b.t).map((x) => [when(x.t), sign + fmtTok(x.tokens) + " at " + fmtPx(x.px), verb + fmtUsd(x.tokens * x.px), nameOf(x.wallet)]).concat(xs.length > 1 ? [["Total", sign + fmtTok(tokens), verb + fmtUsd(usd), ""]] : []));
    chip.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") open(); });
    chip.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideTip(); });
    chip.addEventListener("focus", open); chip.addEventListener("blur", hideTip);
    chip.addEventListener("click", (e) => { if (e.pointerType !== "mouse") open(); });
    cell.appendChild(chip);
  }
  return cell;
}
