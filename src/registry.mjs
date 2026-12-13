// Список токенов, которым управляет администратор. Основа — config/tokens.json из git; изменения с сайта лежат в
// data/tokens-admin.json: { added: { ключ: описание }, visible: { ключ: true|false }, removed: { ключ: описание },
// notes: { ключ: [что стоит проверить после автоматического поиска настроек] }, deleted: { ключ токена из git: true } }.
// Виден на главной и открыт всем только токен с visible; скрытый доступен одному администратору.
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const EVM = /^0x[0-9a-fA-F]{40}$/, POOL = /^0x[0-9a-fA-F]{64}$/, BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/* символ и название страницы вставляют в разметку, поэтому набор знаков ограничен */
const SYMBOL = /^[A-Za-z0-9$._\/-]{1,16}$/, NAME = /^[\p{L}\p{N} $._\/()+-]{1,40}$/u;
const KEY = /^[a-z0-9]{2,20}$/, RESERVED = new Set(["constructor", "prototype", "all"]);

export class RegistryError extends Error {}
const need = (ok, text) => { if (!ok) throw new RegistryError(text); };

export function readRegistry(file) {
  const r = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  return { added: r.added ?? {}, visible: r.visible ?? {}, removed: r.removed ?? {}, notes: r.notes ?? {}, deleted: r.deleted ?? {}, plans: r.plans ?? {}, tracking: r.tracking ?? {}, intervals: r.intervals ?? {}, condition: r.condition ?? "activity" };
}
function writeRegistry(file, r) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + ".tmp", JSON.stringify(r, null, 2) + "\n");
  renameSync(file + ".tmp", file); // обрыв записи не оставляет половину файла
}

/** Токены из git и добавленные с сайта; у каждого public (виден всем) и added. */
export function mergeTokens(base, registry) {
  const out = {};
  for (const [key, t] of Object.entries(base)) if (registry.deleted?.[key] !== true) out[key] = { ...t, added: false };
  for (const [key, t] of Object.entries(registry.added)) if (!Object.hasOwn(out, key)) out[key] = { ...t, added: true };
  /* срез с запуска — только для разбора администратором */
  for (const [key, t] of Object.entries(out)) t.public = !t.launchDays && (Object.hasOwn(registry.visible, key) ? registry.visible[key] === true : t.public === true);
  /* режим отслеживания (src/tracking.mjs); без записи токен обычный */
  for (const [key, t] of Object.entries(out)) if (Object.hasOwn(registry.tracking ?? {}, key)) t.tracking = registry.tracking[key].mode;
  for (const [key, t] of Object.entries(out)) if (Object.hasOwn(registry.intervals ?? {}, key)) t.interval = registry.intervals[key];
  return out;
}

const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** Проверяет описание нового токена и возвращает только известные поля. */
export function parseToken(input) {
  const s = (v) => String(v ?? "").trim();
  const key = s(input.key).toLowerCase(), chain = s(input.chain) || "robinhood";
  need(KEY.test(key) && !RESERVED.has(key), "key: 2 to 20 Latin letters and digits");
  need(chain === "robinhood" || chain === "elysium" || chain === "solana", "network: robinhood, elysium or solana");
  const t = { symbol: s(input.symbol), name: s(input.name), address: s(input.address), decimals: Number(input.decimals), supply: Number(input.supply) };
  need(SYMBOL.test(t.symbol), "symbol: up to 16 characters, Latin letters, digits and $ . _ / -");
  need(NAME.test(t.name), "name: up to 40 characters, no quotes or markup characters");
  need(int(t.decimals, 0, 36), "decimals: an integer from 0 to 36");
  need(Number.isFinite(t.supply) && t.supply > 0, "supply: a positive number");
  if (chain === "solana") {
    need(BASE58.test(t.address), "Solana token address not recognized");
    const quotes = {};
    for (const [mint, q] of Object.entries(input.quotes ?? {})) {
      need(BASE58.test(mint) && NAME.test(s(q?.name)) && BASE58.test(s(q?.geckoPool)), "quotes: address, name and geckoPool");
      quotes[mint] = { name: s(q.name), geckoPool: s(q.geckoPool) };
    }
    return { key, token: { chain, ...t, ...(Object.keys(quotes).length ? { quotes } : {}) } };
  }
  need(EVM.test(t.address), "token address: 0x and 40 characters");
  t.address = t.address.toLowerCase();
  const poolId = s(input.poolId).toLowerCase(), startBlock = Number(input.startBlock), curve = s(input.curve).toLowerCase();
  /* без пула — только токен, который ещё торгуется на кривой */
  need(poolId ? POOL.test(poolId) : !!curve, "poolId: 0x and 64 characters; without a pool a launch curve is required");
  need(int(startBlock, 1, 2 ** 40), "start block: a positive integer");
  const extra = { ...(poolId ? { poolId } : {}), startBlock };
  if (curve) {
    need(EVM.test(curve), "curve: 0x and 40 characters");
    extra.curve = curve;
    if (poolId) {
      const range = (input.curveRange ?? []).map(Number);
      need(range.length === 2 && int(range[0], 1, 2 ** 40) && int(range[1], range[0], 2 ** 40), "a curve needs a first and a last block");
      extra.curveRange = range;
    }
  }
  /* пул торгуется не к нативной монете, а к токену: его имя, адрес и пул к стейблу, по которому считается курс */
  if (input.quote) {
    const q = input.quote, quote = { name: s(q.name), address: s(q.address).toLowerCase(), geckoPool: s(q.geckoPool).toLowerCase() };
    need(NAME.test(quote.name) && EVM.test(quote.address) && (POOL.test(quote.geckoPool) || EVM.test(quote.geckoPool)), "quote: name, token address and pool against a stablecoin");
    extra.quote = quote;
  }
  /* у Robinhood поле сети не пишется: так записаны токены, добавленные до других сетей */
  return { key, token: { ...(chain === "robinhood" ? {} : { chain }), ...t, ...extra } };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Новый токен скрыт, пока администратор его не проверит. hasData(address) — есть ли в базе расчёт по адресу. */
export function addToken(file, base, input, hasData = () => false, notes = []) {
  const { key, token } = parseToken(input), r = readRegistry(file), all = mergeTokens(base, r);
  need(!Object.hasOwn(all, key), "key already taken");
  need(!Object.values(all).some((t) => t.address.toLowerCase() === token.address.toLowerCase()), "this address is already in the list");
  /* расчёт продолжается с сохранённого блока: с другими настройками он молча смешал бы старое с новым */
  const old = Object.values(r.removed).find((t) => t.address === token.address);
  need(!hasData(token.address) || same(old, token), "the database still holds a calculation for this address with other settings: delete it first (scripts/prune-tokens.mjs)");
  r.added[key] = token;
  r.visible[key] = false;
  if (notes.length) r.notes[key] = notes.map(String);
  for (const [k, t] of Object.entries(r.removed)) if (t.address === token.address) delete r.removed[k];
  writeRegistry(file, r);
  return key;
}

/** Токен перешёл с кривой на пул: настройки дополняются, кривая закрывается блоком создания пула. */
export function setPool(file, key, poolId, poolBlock) {
  const r = readRegistry(file), t = Object.hasOwn(r.added, key) ? r.added[key] : null;
  need(t && t.curve && !t.poolId, "a pool is assigned only to a token on the curve");
  need(POOL.test(poolId) && int(poolBlock, t.startBlock, 2 ** 40), "invalid pool");
  Object.assign(t, { poolId: poolId.toLowerCase(), curveRange: [t.startBlock, poolBlock] });
  r.notes[key] = [...(r.notes[key] ?? []).filter((n) => !n.startsWith(ON_CURVE)), "token moved from the curve to a pool at block " + poolBlock];
  writeRegistry(file, r);
}

export const ON_CURVE = "token still trades on the curve";

export function setVisible(file, base, key, visible) {
  const r = readRegistry(file);
  const all = mergeTokens(base, r);
  need(Object.hasOwn(all, key), "no such token");
  need(!visible || !all[key].launchDays, "a slice from launch is for the admin only");
  r.visible[key] = visible === true;
  writeRegistry(file, r);
}

/** Режим отслеживания: normal или stopped; у обычного записи нет. */
export function setTracking(file, base, key, mode) {
  const r = readRegistry(file);
  need(Object.hasOwn(mergeTokens(base, r), key), "no such token");
  need(["normal", "stopped"].includes(mode), "mode: normal or stopped");
  if (mode === "normal") delete r.tracking[key]; else r.tracking[key] = { mode, at: Date.now() };
  writeRegistry(file, r);
}

/** Общее условие интервала обновления (src/tracking.mjs). */
export function setCondition(file, condition) {
  const r = readRegistry(file);
  need(["activity", "whales", "silence"].includes(condition), "condition: activity, whales or silence");
  r.condition = condition;
  writeRegistry(file, r);
}

/** Свой интервал токена; auto — снова по общему условию. */
export function setOwnInterval(file, base, key, interval) {
  const r = readRegistry(file);
  need(Object.hasOwn(mergeTokens(base, r), key), "no such token");
  need(["auto", "10min", "hour", "day", "3days"].includes(interval), "interval: auto, 10min, hour, day or 3days");
  if (interval === "auto") delete r.intervals[key]; else r.intervals[key] = interval;
  writeRegistry(file, r);
}

/** Окно истории токена Solana: считать только последние days дней (0 — всю историю). Только для добавленных с сайта. */
export function setHistoryDays(file, key, days) {
  const r = readRegistry(file), t = Object.hasOwn(r.added, key) ? r.added[key] : null;
  need(t, "the history window is set only for tokens added from the site");
  need(t.chain === "solana", "the history window exists only for Solana tokens");
  need(!t.launchDays, "this token is a slice from launch: delete it and add again to change the window");
  need(Number.isInteger(days) && days >= 0 && days <= 365, "number of days from 0 to 365");
  if (days) t.historyDays = days; else delete t.historyDays;
  writeRegistry(file, r);
}

/** Выбор по карточке до первого расчёта: all — вся история, last — последние days дней, first — срез: первые days дней с запуска. */
export function setWindow(file, key, mode, days) {
  const r = readRegistry(file), t = Object.hasOwn(r.added, key) ? r.added[key] : null;
  need(t, "the history window is set only for tokens added from the site");
  need(t.chain === "solana", "the history window exists only for Solana tokens");
  need(["all", "first", "last"].includes(mode), "mode: all, first or last");
  need(mode === "all" || (Number.isInteger(days) && days >= 1 && days <= 3650), "number of days from 1 to 3650");
  delete t.historyDays;
  delete t.launchDays;
  if (mode === "last") t.historyDays = days;
  if (mode === "first") { t.launchDays = days; r.visible[key] = false; }
  writeRegistry(file, r);
}

/** Оценка первого расчёта (src/estimate.mjs) и что известно о токене: { est?, info?, ask } — показывается в админке. */
export function setPlan(file, key, plan) {
  const r = readRegistry(file);
  need(Object.hasOwn(r.added, key), "no such token");
  r.plans[key] = plan;
  writeRegistry(file, r);
}

/** Убирает токен из списка; расчёт в базе остаётся. Токен из git (config/tokens.json) помечается удалённым в реестре, сам файл не трогается.
 *  confirm должен повторять ключ. */
export function removeToken(file, key, confirm, base = {}) {
  const r = readRegistry(file), fromSite = Object.hasOwn(r.added, key), fromGit = !fromSite && Object.hasOwn(base, key) && r.deleted[key] !== true;
  need(fromSite || fromGit, "no such token");
  need(confirm === key, "enter the token key to delete");
  if (fromSite) { r.removed[key] = r.added[key]; delete r.added[key]; }
  else { r.removed[key] = { ...base[key] }; r.deleted[key] = true; }
  delete r.visible[key];
  delete r.notes[key];
  delete r.plans[key];
  delete r.tracking[key];
  delete r.intervals[key];
  writeRegistry(file, r);
}
