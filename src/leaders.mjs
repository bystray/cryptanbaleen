// Кандидаты в «прибыльные кошельки»: топ по токену и общий список по нескольким токенам. Без сети и базы.
// Оборот — покупки плюс продажи в пуле по сохранённым операциям ([сек, код, токены, цена]: 1 покупка, 2 продажа), только с ценой.
// Итог — как в круге Залива (totalOf): продажи плюс открытая часть по курсу сейчас.
import { totalOf } from "./traders.mjs";
import { flowsOf, roleOf } from "./bubbles.mjs";

/** Миникапы: оборот от 500 долларов (решение владельца 2026-12-04). */
export const LEADERS_RULE = { minTurnoverUsd: 500, top: 10, minTokens: 2 };

const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s || "[]") : s ?? []; } catch { return []; } };

/** Оборот в пуле, доллары, и число продаж. */
export function turnoverOf(trades) {
  let usd = 0, sells = 0;
  for (const [, code, tokens, price] of trades) {
    if ((code === 1 || code === 2) && price > 0) usd += tokens * price;
    if (code === 2) sells++;
  }
  return { usd, sells };
}


/**
 * Строки позиций токена → все кошельки, прошедшие порог, по убыванию итога. Берутся кошельки в плюсе с оборотом не меньше порога,
 * приходившие в токен покупкой в пуле (транзитные relay отсеиваются). skip(wallet) — служебные адреса.
 * approx — операции усечены или есть приход без цены, итог приблизительный.
 */
export function tokenLeaders(rows, px, { skip = () => false, rule = LEADERS_RULE } = {}) {
  const out = [];
  for (const r of rows) {
    if (skip(r.wallet)) continue;
    const trades = parse(r.trades), { usd, sells } = turnoverOf(trades);
    if (usd < rule.minTurnoverUsd) continue;
    if (roleOf(flowsOf(trades), r.remaining) === "relay") continue;
    const total = totalOf(r, px);
    if (!(total > 0)) continue;
    const approx = (r.ntr ?? trades.length) > trades.length || r.unpriced_amount > 1e-9 || trades.some((t) => t[1] === 3);
    out.push({ wallet: r.wallet, total, turnover: usd, sells, approx, held: r.remaining > 0.001 });
  }
  return out.sort((a, b) => b.total - a.total);
}

/**
 * {ключ токена: все прошедшие порог} → общий список: кошельки, прошедшие порог минимум в minTokens токенах (не обязательно в топ-10);
 * сначала по числу токенов, потом по сумме итогов. rank — место в токене (с 1), top — вошёл ли в его топ.
 */
export function crossLeaders(byToken, { rule = LEADERS_RULE } = {}) {
  const m = new Map();
  for (const [key, list] of Object.entries(byToken)) list.forEach((x, i) => {
    const e = m.get(x.wallet) ?? { wallet: x.wallet, tokens: [], total: 0, turnover: 0, approx: false };
    e.tokens.push({ key, total: x.total, rank: i + 1, top: i < rule.top, approx: x.approx });
    e.total += x.total; e.turnover += x.turnover; e.approx ||= x.approx;
    m.set(x.wallet, e);
  });
  return [...m.values()].filter((e) => e.tokens.length >= rule.minTokens)
    .map((e) => ({ ...e, tokens: e.tokens.sort((a, b) => b.total - a.total) }))
    .sort((a, b) => b.tokens.length - a.tokens.length || b.total - a.total);
}
