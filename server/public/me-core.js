// Расчёты страницы «Мои кошельки» без DOM: адреса с одинаковой подписью — один кошелёк; позиции делятся на открытые и закрытые.

const DUST = 0.001;
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);

/** [{ name, wallets: [{wallet, label}] }] в порядке первого адреса группы. Регистр подписи не важен; адрес без подписи — сам по себе. */
export function groupWallets(wallets) {
  const groups = new Map();
  for (const w of wallets) {
    const label = String(w.label ?? "").trim(), id = label ? "l:" + label.toLowerCase() : "w:" + w.wallet;
    if (!groups.has(id)) groups.set(id, { name: label || short(w.wallet), wallets: [] });
    groups.get(id).wallets.push(w);
  }
  return [...groups.values()];
}

/** Сумма строк /api/mine: остаток, стоимость по цене price, средний вход по известной цене, открытая и реализованная прибыль. */
function sum(rows, price, supply) {
  const s = { remaining: 0, priced: 0, cost: 0, realized: 0, open: null };
  for (const r of rows) {
    s.remaining += r.remaining; s.priced += r.priced; s.cost += r.cost; s.realized += r.realized;
    if (r.open != null) s.open = (s.open ?? 0) + r.open;
  }
  const held = s.remaining > DUST;
  return { ...s, held, pct: (s.remaining / supply) * 100, value: held && price > 0 ? s.remaining * price : null, entryCap: s.priced > 0 ? (s.cost / s.priced) * supply : null };
}

/**
 * results — [{ key, d }], d — ответ /api/mine по токену. Открытые (остаток есть) — по убыванию стоимости, без цены в конце;
 * в parts — кошельки (группы) с остатком или с реализованным результатом. openPl и closedPl — итоги по разделам.
 */
export function splitPositions(results, wallets) {
  const groups = groupWallets(wallets), open = [], closed = [];
  for (const { key, d } of results) {
    const found = new Map(d.wallets.filter((w) => w.found).map((w) => [w.wallet, w]));
    if (!found.size) continue;
    const total = sum([...found.values()], d.price, d.supply);
    const parts = groups.map((g) => {
      const rows = g.wallets.map((w) => found.get(w.wallet)).filter(Boolean);
      return rows.length ? { name: g.name, ...sum(rows, d.price, d.supply) } : null;
    }).filter((p) => p && (p.held || Math.abs(p.realized) >= 0.005))
      .sort((a, b) => b.remaining - a.remaining);
    (total.held ? open : closed).push({ key, symbol: d.symbol, ...total, parts });
  }
  open.sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  return { open, closed, openPl: open.reduce((s, x) => s + (x.open ?? 0), 0), closedPl: closed.reduce((s, x) => s + x.realized, 0) };
}
