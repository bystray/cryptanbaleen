// «Группа похожих сделок»: разные кошельки почти одновременно сделали сделки в одну сторону на близкие суммы.
// Это наблюдение о сделках, а не вывод о владельце. При таких порогах случайно расставленные во времени сделки
// OffRouter и PACC групп не давали (30.11, три прогона).
export const GROUP_RULE = { minWallets: 4, windowMs: 60_000, tolerance: 0.02, minUsd: 5 };

const median = (list) => (list.length ? list.slice().sort((a, b) => a - b)[list.length >> 1] : null);

/** Когда кошелёк после сделки группы отдал не меньше 99 % её объёма (продажами и переводами), мс; null — не отдал. */
function exitAt(trades, deal) {
  let out = 0, started = false;
  for (const [sec, code, tokens] of trades) {
    if (sec * 1000 < deal.ms) continue;
    if (!started) { started = sec * 1000 === deal.ms && code === 1 && tokens === deal.tok; continue; }
    if (code === 2 || code === 4) { out += tokens; if (out >= deal.tok * 0.99) return sec * 1000; }
  }
  return null;
}

/** positions = [{ wallet, trades: [[секунды, код, токены, цена], …] }] → группы по порядку времени. */
export function findGroups(positions, rule = GROUP_RULE) {
  const trades = new Map(), deals = [];
  for (const p of positions) {
    trades.set(p.wallet, p.trades);
    for (const [sec, code, tok, px] of p.trades) {
      if ((code !== 1 && code !== 2) || !px || tok * px < rule.minUsd) continue;
      deals.push({ wallet: p.wallet, ms: sec * 1000, side: code === 1 ? "buy" : "sell", tok, usd: tok * px });
    }
  }
  deals.sort((a, b) => a.ms - b.ms);
  const groups = [], used = new Set();
  for (const side of ["buy", "sell"]) {
    const list = deals.filter((d) => d.side === side);
    for (let i = 0; i < list.length; i++) {
      const first = list[i];
      if (used.has(first)) continue;
      const members = [first], who = new Set([first.wallet]);
      for (let j = i + 1; j < list.length && list[j].ms - first.ms <= rule.windowMs; j++) {
        const d = list[j];
        if (!used.has(d) && !who.has(d.wallet) && Math.abs(d.usd / first.usd - 1) <= rule.tolerance) { members.push(d); who.add(d.wallet); }
      }
      if (members.length < rule.minWallets) continue;
      for (const d of members) used.add(d);
      const usd = members.map((d) => d.usd);
      /* для покупок важно, кто из участников уже избавился от купленного и как быстро */
      const exits = side === "buy" ? members.map((d) => { const at = exitAt(trades.get(d.wallet), d); return at == null ? null : at - d.ms; }).filter((v) => v != null) : [];
      groups.push({ side, from: first.ms, to: members.at(-1).ms, usd: usd.reduce((a, v) => a + v, 0), minUsd: Math.min(...usd), maxUsd: Math.max(...usd),
        exited: exits.length, exitMedianMs: median(exits), members });
    }
  }
  return groups.sort((a, b) => a.from - b.from);
}

/** Для метки на графике: без адресов. */
export const groupMarks = (groups) => groups.map((g) => ({ side: g.side, at: g.members.map((d) => d.ms) }));

/** Группы, задевающие интервал [from, to): сводка без адресов и принадлежность кошельков (номер группы с 1). */
export function groupsInCandle(groups, from, to) {
  const summaries = [], of = new Map();
  const hit = groups.map((g) => ({ g, inside: g.members.filter((d) => d.ms >= from && d.ms < to) })).filter((x) => x.inside.length)
    .sort((a, b) => b.g.usd - a.g.usd);
  hit.forEach(({ g, inside }, i) => {
    summaries.push({ side: g.side, wallets: g.members.length, usd: g.usd, minUsd: g.minUsd, maxUsd: g.maxUsd, seconds: Math.round((g.to - g.from) / 1000),
      insideUsd: inside.reduce((a, d) => a + d.usd, 0), exited: g.exited, exitMedianMs: g.exitMedianMs });
    for (const d of g.members) if (!of.has(d.wallet)) of.set(d.wallet, i + 1);
  });
  return { summaries, of };
}
