// Список токенов, которым управляет администратор. Основа — config/tokens.json из git; изменения с сайта лежат в
// data/tokens-admin.json: { added: { ключ: описание }, visible: { ключ: true|false }, removed: { ключ: описание },
// notes: { ключ: [что стоит проверить после автоматического поиска настроек] } }.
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
  return { added: r.added ?? {}, visible: r.visible ?? {}, removed: r.removed ?? {}, notes: r.notes ?? {} };
}
function writeRegistry(file, r) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + ".tmp", JSON.stringify(r, null, 2) + "\n");
  renameSync(file + ".tmp", file); // обрыв записи не оставляет половину файла
}

/** Токены из git и добавленные с сайта; у каждого public (виден всем) и added. */
export function mergeTokens(base, registry) {
  const out = {};
  for (const [key, t] of Object.entries(base)) out[key] = { ...t, added: false };
  for (const [key, t] of Object.entries(registry.added)) if (!Object.hasOwn(out, key)) out[key] = { ...t, added: true };
  for (const [key, t] of Object.entries(out)) t.public = Object.hasOwn(registry.visible, key) ? registry.visible[key] === true : t.public === true;
  return out;
}

const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

/** Проверяет описание нового токена и возвращает только известные поля. */
export function parseToken(input) {
  const s = (v) => String(v ?? "").trim();
  const key = s(input.key).toLowerCase(), chain = s(input.chain) || "robinhood";
  need(KEY.test(key) && !RESERVED.has(key), "ключ: от 2 до 20 латинских букв и цифр");
  need(chain === "robinhood" || chain === "elysium" || chain === "solana", "сеть: robinhood, elysium или solana");
  const t = { symbol: s(input.symbol), name: s(input.name), address: s(input.address), decimals: Number(input.decimals), supply: Number(input.supply) };
  need(SYMBOL.test(t.symbol), "символ: до 16 знаков, латиница, цифры и $ . _ / -");
  need(NAME.test(t.name), "название: до 40 знаков, без кавычек и знаков разметки");
  need(int(t.decimals, 0, 36), "decimals: целое от 0 до 36");
  need(Number.isFinite(t.supply) && t.supply > 0, "эмиссия: положительное число");
  if (chain === "solana") {
    need(BASE58.test(t.address), "адрес токена Solana не распознан");
    const quotes = {};
    for (const [mint, q] of Object.entries(input.quotes ?? {})) {
      need(BASE58.test(mint) && NAME.test(s(q?.name)) && BASE58.test(s(q?.geckoPool)), "котировки: адрес, name и geckoPool");
      quotes[mint] = { name: s(q.name), geckoPool: s(q.geckoPool) };
    }
    return { key, token: { chain, ...t, ...(Object.keys(quotes).length ? { quotes } : {}) } };
  }
  need(EVM.test(t.address), "адрес токена: 0x и 40 знаков");
  t.address = t.address.toLowerCase();
  const poolId = s(input.poolId).toLowerCase(), startBlock = Number(input.startBlock), curve = s(input.curve).toLowerCase();
  /* без пула — только токен, который ещё торгуется на кривой */
  need(poolId ? POOL.test(poolId) : !!curve, "poolId: 0x и 64 знака; без пула нужна кривая запуска");
  need(int(startBlock, 1, 2 ** 40), "начальный блок: положительное целое");
  const extra = { ...(poolId ? { poolId } : {}), startBlock };
  if (curve) {
    need(EVM.test(curve), "кривая: 0x и 40 знаков");
    extra.curve = curve;
    if (poolId) {
      const range = (input.curveRange ?? []).map(Number);
      need(range.length === 2 && int(range[0], 1, 2 ** 40) && int(range[1], range[0], 2 ** 40), "для кривой нужны первый и последний блок");
      extra.curveRange = range;
    }
  }
  /* у Robinhood поле сети не пишется: так записаны токены, добавленные до других сетей */
  return { key, token: { ...(chain === "robinhood" ? {} : { chain }), ...t, ...extra } };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Новый токен скрыт, пока администратор его не проверит. hasData(address) — есть ли в базе расчёт по адресу. */
export function addToken(file, base, input, hasData = () => false, notes = []) {
  const { key, token } = parseToken(input), r = readRegistry(file), all = mergeTokens(base, r);
  need(!Object.hasOwn(all, key), "ключ уже занят");
  need(!Object.values(all).some((t) => t.address.toLowerCase() === token.address.toLowerCase()), "этот адрес уже есть в списке");
  /* расчёт продолжается с сохранённого блока: с другими настройками он молча смешал бы старое с новым */
  const old = Object.values(r.removed).find((t) => t.address === token.address);
  need(!hasData(token.address) || same(old, token), "по этому адресу в базе остался расчёт с другими настройками: сначала удалите его (scripts/prune-tokens.mjs)");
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
  need(t && t.curve && !t.poolId, "пул назначается только токену на кривой");
  need(POOL.test(poolId) && int(poolBlock, t.startBlock, 2 ** 40), "неверный пул");
  Object.assign(t, { poolId: poolId.toLowerCase(), curveRange: [t.startBlock, poolBlock] });
  r.notes[key] = [...(r.notes[key] ?? []).filter((n) => !n.startsWith(ON_CURVE)), "токен перешёл с кривой на пул в блоке " + poolBlock];
  writeRegistry(file, r);
}

export const ON_CURVE = "токен ещё торгуется на кривой";

export function setVisible(file, base, key, visible) {
  const r = readRegistry(file);
  need(Object.hasOwn(mergeTokens(base, r), key), "нет такого токена");
  r.visible[key] = visible === true;
  writeRegistry(file, r);
}

/** Окно истории токена Solana: считать только последние days дней (0 — всю историю). Только для добавленных с сайта. */
export function setHistoryDays(file, key, days) {
  const r = readRegistry(file), t = Object.hasOwn(r.added, key) ? r.added[key] : null;
  need(t, "окно истории задаётся только токенам, добавленным с сайта");
  need(t.chain === "solana", "окно истории есть только у токенов Solana");
  need(Number.isInteger(days) && days >= 0 && days <= 365, "число дней от 0 до 365");
  if (days) t.historyDays = days; else delete t.historyDays;
  writeRegistry(file, r);
}

/** Убирает из списка только добавленный с сайта; расчёт в базе остаётся. confirm должен повторять ключ. */
export function removeToken(file, key, confirm) {
  const r = readRegistry(file);
  need(Object.hasOwn(r.added, key), "удаляются только токены, добавленные с сайта; остальные можно скрыть");
  need(confirm === key, "для удаления введите ключ токена");
  r.removed[key] = r.added[key];
  delete r.added[key];
  delete r.visible[key];
  delete r.notes[key];
  writeRegistry(file, r);
}
