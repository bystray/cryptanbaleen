// Новые и вышедшие кошельки за период. Остаток на начало периода восстанавливается из сохранённых операций кошелька:
// от нынешнего баланса назад. Операция: [секунды, код 1 покупка / 2 продажа / 3 приход / 4 уход, токены, цена, контрагент].

/** Остаток больше этого числа токенов считается позицией (правило сайта cryptan.club). */
export const DUST = 1000;
/** Нижняя граница рыбки Залива, доля эмиссии (0,05 %): от неё фигура рисуется, ниже — «мелкие». */
export const FISH_MIN = 0.0005;
export const PERIOD_HOURS = [0.25, 1, 3, 24, 72, 336];
const GROUPS = ["whale", "mid", "small"];

const sign = (code) => (code === 1 || code === 3 ? 1 : -1);
export const groupOf = (balance, supply) => (balance >= supply * 0.01 ? "whale" : balance >= supply * FISH_MIN ? "mid" : "small");

/**
 * Кошелёк за период с момента since (мс).
 * before — остаток на начало периода; null, если сохранённые операции (последние 400) не достают до начала периода.
 * crossed(порог) — когда остаток в последний раз за период поднялся выше порога (мс) или null.
 */
export function walletPeriod({ balance, trades, ntr }, since) {
  if (ntr > trades.length && trades.length && trades[0][0] * 1000 >= since) return { before: null };
  let before = balance, i = trades.length, bought = 0, boughtUsd = 0;
  while (i > 0 && trades[i - 1][0] * 1000 >= since) {
    const [, code, tokens, px] = trades[--i];
    before -= sign(code) * tokens;
    if (code === 1) { bought += tokens; boughtUsd += tokens * (px || 0); }
  }
  const crossed = (limit) => {
    let after = balance;
    for (let k = trades.length - 1; k >= i; k--) {
      const prev = after - sign(trades[k][1]) * trades[k][2];
      if (prev <= limit && after > limit) return trades[k][0] * 1000;
      after = prev;
    }
    return null;
  };
  return { before, bought, boughtUsd, crossed };
}

const emptyTotals = () => ({ was: 0, now: 0, fresh: 0, freshBought: 0, freshTransfer: 0, exited: 0, unknown: 0, moves: {},
  groups: Object.fromEntries(GROUPS.map((g) => [g, { was: 0, now: 0, fresh: 0, exited: 0, moved: 0 }])) });

/**
 * Добавляет кошелёк в итоги периода: новые считаются по группе нынешнего остатка, вышедшие — по группе остатка на начало,
 * сменившие группу — переходом. Поэтому в каждой группе: стало = было + новые − вышедшие + переходы.
 */
export function addToTotals(t, p, balance, supply) {
  if (p.before == null) { t.unknown++; return; }
  const had = p.before > DUST, has = balance > DUST;
  if (had) { t.was++; t.groups[groupOf(p.before, supply)].was++; }
  if (has) { t.now++; t.groups[groupOf(balance, supply)].now++; }
  if (!had && has) {
    t.fresh++; t.groups[groupOf(balance, supply)].fresh++;
    if (p.bought > 0) t.freshBought++; else t.freshTransfer++;
  }
  if (had && !has) { t.exited++; t.groups[groupOf(p.before, supply)].exited++; }
  if (had && has) {
    const from = groupOf(p.before, supply), to = groupOf(balance, supply);
    if (from !== to) { t.groups[from].moved--; t.groups[to].moved++; t.moves[from + ">" + to] = (t.moves[from + ">" + to] || 0) + 1; }
  }
}

/**
 * Метка фигуры Залива за период или null. Показывается только у тех, кто сейчас держит от 0,05 % эмиссии:
 * new — на начало периода токена не было; whale — перешёл порог 1 %; in — токен был, но меньше 0,05 %.
 */
export function markOf(p, balance, supply) {
  if (p.before == null || balance < supply * FISH_MIN) return null;
  let kind, limit;
  if (p.before <= DUST) { kind = "new"; limit = DUST; }
  else if (balance >= supply * 0.01 && p.before < supply * 0.01) { kind = "whale"; limit = supply * 0.01; }
  else if (p.before < supply * FISH_MIN) { kind = "in"; limit = supply * FISH_MIN; }
  else return null;
  /* остаток ровно на пороге: пересечения «строго выше» нет, а метка по правилам положена — берём без времени */
  return { kind, at: p.crossed(limit), usd: p.boughtUsd, bought: p.bought > 0 };
}

export const emptyChanges = () => Object.fromEntries(PERIOD_HOURS.map((h) => [h, emptyTotals()]));
