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

/**
 * Ячейка колонки: зелёная полоса покупок и красная продажа, длина по сумме относительно самого крупного итога на схеме (max).
 * Подсказка полосы — сами сделки (до 8 последних): время, количество, цена, кошелёк.
 * fmtUsd, fmtTok, fmtPx, nameOf — форматы страницы.
 */
export function tradeCell(items, max, { fmtUsd, fmtTok, fmtPx, nameOf }) {
  const cell = document.createElement("div");
  cell.className = "lm-tr-c";
  if (!items?.length) return cell;
  const t = sideTotals(items);
  for (const side of ["buy", "sell"]) {
    const xs = items.filter((x) => x.kind === side);
    if (!xs.length) continue;
    const usd = side === "buy" ? t.buy : t.sell, bar = document.createElement("div");
    bar.className = "lm-tr-b lm-tr-" + side;
    bar.style.width = Math.max(52, Math.round((usd / (max || usd)) * 100)) + "%";
    bar.textContent = (side === "buy" ? "bought " : "sold ") + fmtUsd(usd) + (xs.length > 1 ? " · " + xs.length : "");
    const last = xs.slice().sort((a, b) => b.t - a.t).slice(0, 8);
    bar.title = (side === "buy" ? "Bought" : "Sold") + " in this row: " + xs.length + "\n" + last.map((x) => when(x.t) + " · " + fmtTok(x.tokens) + " at " + fmtPx(x.px) + " · " + nameOf(x.wallet)).join("\n") + (xs.length > last.length ? "\n…" : "");
    cell.appendChild(bar);
  }
  return cell;
}
