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
  for (const [i, cols] of [["Tokens", "Price", "Paid/Rcv", "Time", "Wallet"], ...lines].entries()) {
    const r = document.createElement("div");
    r.className = i ? "r" : "r n";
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
  document.addEventListener("pointerdown", (e) => { if (tip && !e.target.closest?.(".lm-tr-line")) hideTip(); }, true);
}

/**
 * Итог моих сделок в выбранном периоде от средней цены покупок. m — суммы по моим кошелькам: buy/sell (токены), buyUsd/sellUsd, buyN/sellN;
 * price — цена сейчас. closed — закрытая часть: min(куплено, продано) токенов, результат в долларах и в процентах от покупки.
 * open — что осталось: long, если куплено больше (цена входа — средняя покупка), short, если продано больше (цена входа — средняя продажа,
 * то есть продано из запаса до периода); tokens у short отрицательные, cost — вложено (long) или получено (short), pl — результат остатка
 * по цене сейчас, pct — от cost. Разница меньше полупроцента оборота считается нулём. Без цены сейчас pl и pct равны null.
 */
export function selectionResult(m, price) {
  const buyPx = m.buy > 0 ? m.buyUsd / m.buy : 0, sellPx = m.sell > 0 ? m.sellUsd / m.sell : 0;
  const matched = Math.min(m.buy, m.sell);
  const closed = matched > 0 && buyPx > 0 ? { tokens: matched, usd: matched * (sellPx - buyPx), pct: sellPx / buyPx - 1 } : null;
  let net = m.buy - m.sell;
  if (Math.abs(net) <= Math.max(m.buy, m.sell) * 0.005) net = 0;
  let open = null;
  if (net !== 0) {
    const long = net > 0, entry = long ? buyPx : sellPx, tokens = Math.abs(net), cost = tokens * entry;
    const pl = price > 0 && entry > 0 ? tokens * (long ? price - entry : entry - price) : null;
    open = { dir: long ? "long" : "short", tokens: long ? tokens : -tokens, entry, cost, pl, pct: pl != null && cost > 0 ? pl / cost : null };
  }
  return { buyPx, sellPx, closed, open };
}

/**
 * Что из каждой покупки ещё на руках: проход по всем операциям кошелька в их порядке по LIFO, как на сервере
 * (покупка и приход переводом кладут партию сверху, продажа и уход переводом снимают с верхней).
 * rows — сделки кошелька из /api/trades, until — момент, на который смотрим. Возвращает операции до этого момента; у покупки open — остаток.
 * История обрезана до последних операций, но по LIFO это не меняет остатки тех покупок, что в ней есть.
 */
export function withOpen(rows, until = Infinity) {
  const out = [], stack = [];
  for (const x of rows ?? []) {
    if (x.t > until) continue;
    const c = { ...x, open: 0 };
    out.push(c);
    if (x.kind === "buy" || x.kind === "in") { c.open = x.tokens; stack.push(c); continue; }
    let need = x.tokens;
    while (need > 0.001 && stack.length) {
      const l = stack[stack.length - 1], take = Math.min(need, l.open);
      l.open -= take; need -= take;
      if (l.open <= 0.001) stack.pop();
    }
  }
  return out;
}

/**
 * Строки ряда: купленное и ещё не проданное, купленное и уже закрытое, продажи. Покупка, проданная частично, делится на две строки;
 * остаток меньше полупроцента считается нулевым. closed — строка показывается бледной. Дорогая цена выше, при равной — открытая.
 */
export function parts(items) {
  const open = [], done = [], sold = [];
  for (const x of items ?? []) {
    if (x.kind === "sell") { sold.push(x); continue; }
    let held = x.open ?? x.tokens;
    if (held < x.tokens * 0.005) held = 0;
    else if (held > x.tokens * 0.995) held = x.tokens;
    if (held) open.push({ ...x, tokens: held });
    if (held < x.tokens) done.push({ ...x, tokens: x.tokens - held });
  }
  const out = [];
  for (const [xs, closed] of [[open, false], [done, true], [sold, true]]) for (const s of sides(xs)) out.push({ ...s, closed });
  return out.sort((a, b) => b.price - a.price || a.closed - b.closed);
}

/** Стороны ряда: покупки и продажи с суммой токенов, долларов и средней ценой; дорогая цена первой (выше на лесенке). */
export function sides(items) {
  const out = [];
  for (const side of ["buy", "sell"]) {
    const xs = (items ?? []).filter((x) => x.kind === side);
    if (!xs.length) continue;
    const tokens = xs.reduce((a, x) => a + x.tokens, 0), usd = xs.reduce((a, x) => a + x.tokens * x.px, 0);
    out.push({ side, tokens, usd, price: usd / tokens, items: xs });
  }
  return out.sort((a, b) => b.price - a.price);
}

/* Строка таблицы: токены, цена, сумма. Покупка зелёная со знаком «+», продажа красная со знаком «−» */
function line({ side, tokens, price, usd }, { fmtUsd, fmtTok, fmtPx, fmtPxShort = fmtPx }) {
  const row = document.createElement("div");
  row.className = "lm-tr-line lm-tr-" + side;
  for (const text of [(side === "buy" ? "+" : "−") + fmtTok(tokens), fmtPxShort(price), fmtUsd(usd)]) {
    const c = document.createElement("span");
    c.textContent = text;
    row.appendChild(c);
  }
  return row;
}

/**
 * Ячейка колонки в ряду: по строке на покупки и на продажи, цена средняя по сделкам ряда, дорогая выше.
 * Наведение, фокус или касание строки открывают сделки: количество, цена, сумма, дата и время, кошелёк.
 * fmtUsd, fmtTok, fmtPx, nameOf — форматы страницы; fmtPxShort — цена в самой таблице без «$» и «K».
 */
export function tradeCell(items, fmt) {
  const { fmtUsd, fmtTok, fmtPx, fmtPxShort = fmtPx, nameOf } = fmt;
  const cell = document.createElement("div");
  cell.className = "lm-tr-c";
  for (const s of parts(items)) {
    const buy = s.side === "buy", sign = buy ? "+" : "−", row = line(s, fmt);
    if (s.closed) row.classList.add("lm-tr-done");
    row.tabIndex = 0;
    const open = () => showTip(row, (!buy ? "Sold, USD received" : s.closed ? "Bought and already sold (LIFO)" : "Bought, still held") + " in this row: " + s.items.length,
      [...s.items].sort((a, b) => a.t - b.t).map((x) => [sign + fmtTok(x.tokens), fmtPxShort(x.px), fmtUsd(x.tokens * x.px), when(x.t), nameOf(x.wallet)]).concat(s.items.length > 1 ? [[sign + fmtTok(s.tokens), fmtPxShort(s.price), fmtUsd(s.usd), "Total", ""]] : []));
    row.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") open(); });
    row.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideTip(); });
    row.addEventListener("focus", open); row.addEventListener("blur", hideTip);
    row.addEventListener("click", (e) => { if (e.pointerType !== "mouse") open(); });
    cell.appendChild(row);
  }
  return cell;
}

/** Шапка колонки: названия «Tokens · Price · Paid/Rcv» и под ними итог всех покупок и всех продаж. */
export function tradeHead(items, fmt) {
  const head = document.createElement("div");
  head.className = "lm-tr-h";
  const names = document.createElement("div");
  names.className = "lm-tr-line lm-tr-names";
  names.title = "Green, +: bought, USD paid. Red, −: sold, USD received. In the rows, pale: closed (sold by LIFO) and the sales.";
  for (const text of ["Tokens", "Price", "Paid/Rcv"]) {
    const c = document.createElement("span");
    c.textContent = text;
    names.appendChild(c);
  }
  head.appendChild(names);
  for (const s of sides(items)) head.appendChild(line(s, fmt));
  return head;
}

/**
 * Итоговая позиция своих кошельков. total — сумма из /api/mine (остаток, стоимость остатка с известной ценой входа, реализованное, открытое),
 * price — цена сейчас, trades — те же покупки и продажи, что в таблице (null, если не загрузились).
 * moved — сколько остатка пришло (+) или ушло (−) не сделками: переводами. Мелкое расхождение не показывается.
 */
export function positionSummary(total, price, trades) {
  const tokens = total.remaining > 0.001 ? total.remaining : 0;
  const open = tokens ? total.open : null;
  let moved = null;
  if (trades) {
    let net = 0, gross = 0;
    for (const x of trades) { net += x.kind === "buy" ? x.tokens : -x.tokens; gross += x.tokens; }
    const diff = tokens - net;
    if (Math.abs(diff) > Math.max(gross, tokens) * 0.005) moved = diff;
  }
  return {
    tokens, entry: tokens ? total.entry : null, value: price > 0 ? tokens * price : null, cost: tokens ? total.cost : 0,
    realized: total.realized, open, result: open == null && tokens ? null : total.realized + (open ?? 0),
    priced: tokens ? Math.min(1, total.priced / tokens) : 1, moved,
  };
}

/**
 * Строка позиции в шапке («=135.3M · цена входа · вложено») и окно по клику: куплено и продано (totals — из sides), результат и стоимость сейчас.
 * fmtMoney — сумма со знаком; isOpen/onToggle — чтобы окно переживало перестройку схемы.
 */
export function positionBlock(p, { fmtUsd, fmtTok, fmtPx, fmtPxShort = fmtPx, fmtMoney, totals = [], isOpen, onToggle }) {
  const box = document.createElement("div"), line = document.createElement("button"), pop = document.createElement("div");
  box.className = "lm-tr-posbox";
  line.type = "button"; line.className = "lm-tr-line lm-tr-pos";
  line.title = "Position now: tokens held, average entry, cost of what is held. Click for buys, sells and the result";
  const cells = ["=" + fmtTok(p.tokens), p.entry > 0 ? fmtPxShort(p.entry) : "—", fmtUsd(p.cost)].map((text) => {
    const c = document.createElement("span");
    c.textContent = text;
    line.appendChild(c);
    return c;
  });
  const money = (v) => (v == null ? ["—", ""] : [fmtMoney(v), v >= 0 ? "lm-tr-buy" : "lm-tr-sell"]);
  const transfers = p.moved != null ? ["Moved by transfer, not traded", (p.moved >= 0 ? "+" : "−") + fmtTok(Math.abs(p.moved)), ""] : undefined;
  const rows = [
    ["Realized", ...money(p.realized)],
    ["Unrealized", ...money(p.open)],
    ["Total PnL", ...money(p.result)],
    null,
    ["Value", p.value != null ? fmtUsd(p.value) : "—", ""],
    p.priced < 0.995 ? ["Entry price known for", Math.round(p.priced * 100) + " % of tokens", ""] : undefined,
  ];
  pop.className = "lm-tr-pop";
  /* верх окна — те же колонки, что у сделок: куплено, продано и что осталось (цена входа и вложенное в остаток) */
  const totRow = (cls, texts) => {
    const row = document.createElement("div");
    row.className = "tot " + cls;
    for (const text of texts) {
      const c = document.createElement("span");
      c.textContent = text;
      row.appendChild(c);
    }
    pop.appendChild(row);
  };
  if (totals.length) {
    totRow("head", ["", "Tokens", "Price", "Paid/Rcv"]);
    /* покупка всегда раньше продажи, какой бы ни была цена */
    for (const t of [...totals].sort((a, b) => (a.side === "buy" ? 0 : 1) - (b.side === "buy" ? 0 : 1))) {
      const buy = t.side === "buy";
      totRow("lm-tr-" + t.side, [buy ? "Bought" : "Sold", (buy ? "+" : "−") + fmtTok(t.tokens), fmtPxShort(t.price), fmtUsd(t.usd)]);
    }
  }
  /* перевод — не сделка: без этой строки купленное минус проданное не сошлось бы с остатком */
  if (transfers) {
    const row = document.createElement("div"), a = document.createElement("span"), b = document.createElement("b");
    a.textContent = transfers[0]; b.textContent = transfers[1]; row.className = "r"; row.append(a, b);
    pop.appendChild(row);
  }
  totRow("held", ["Held", "=" + fmtTok(p.tokens), p.entry > 0 ? fmtPxShort(p.entry) : "—", fmtUsd(p.cost)]);
  rows.unshift(null);
  for (const r of rows) {
    if (r === undefined) continue;
    const row = document.createElement("div");
    if (r === null) row.className = "sep";
    else {
      const a = document.createElement("span"), b = document.createElement("b");
      a.textContent = r[0]; b.textContent = r[1]; if (r[2]) b.className = r[2];
      row.className = "r"; row.append(a, b);
    }
    pop.appendChild(row);
  }
  const show = (on) => { pop.hidden = !on; line.setAttribute("aria-expanded", String(on)); cells[2].dataset.open = on ? "▴" : "▾"; };
  show(!!isOpen);
  /* клик не должен дойти до списка: там он снимает закреплённые стрелки связей */
  line.onclick = (e) => { e.stopPropagation(); const on = pop.hidden; show(on); onToggle?.(on); };
  pop.onclick = (e) => e.stopPropagation();
  box.append(line, pop);
  return box;
}
