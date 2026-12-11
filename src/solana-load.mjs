// Загрузка истории SPL-токена с бесплатных узлов Solana с продолжением с места остановки.
// Узел не отдаёт журнал пачкой: сначала список подписей по адресу токена, затем каждая транзакция отдельно.
// Хранится не транзакция, а выжимка (изменения балансов по владельцам) в data/solana/<mint>.jsonl — временный кэш, чтобы
// не качать историю повторно; его можно удалить, тогда загрузка начнётся заново.
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { nullProgress } from "./jobs.mjs";
import { forEachLine } from "./lines.mjs";

export const OFFICIAL = "https://api.mainnet-beta.solana.com";
export const PUBLICNODE = "https://solana-rpc.publicnode.com";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const cachePath = (mint) => fileURLToPath(new URL(`../data/solana/${mint}.jsonl`, import.meta.url));
/* список подписей по адресу токена: у токена с бурным запуском их сотни тысяч, и читать его заново после обрыва — час */
export const sigsPath = (mint) => fileURLToPath(new URL(`../data/solana/${mint}.sigs.jsonl`, import.meta.url));
const day = (sec) => new Date(sec * 1000).toISOString().slice(0, 16).replace("T", " ");

/* BALEEN_SOL_RPC — свой (платный или кредитный) узел только для крупных загрузок (heavy): первое чтение подписей и
   пакеты getTransactionsForAddress. Обычная дочитка и сверка балансов идут на бесплатный официальный узел и кредитов не тратят.
   BALEEN_SOL_GAP_MS — пауза между запросами к своему узлу. */
export const customRpc = () => process.env.BALEEN_SOL_RPC || null;

export function makeSolana() {
  const stats = { official: 0, publicnode: 0, limited: 0, publicnodeEmpty: 0, heavy: 0 };
  async function post(url, method, params) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30000) });
    if (r.status === 429) { const e = new Error("429"); e.limited = true; throw e; }
    const j = await r.json();
    if (j.error) { const e = new Error(j.error.message); e.limited = /too many/i.test(j.error.message); throw e; }
    return j.result;
  }
  /** Узел с ограничением частоты: не чаще одного запроса за gap мс; при отказе пауза растёт. */
  function limited(url, minGap, counter) {
    let next = 0, gap = minGap;
    return async function call(method, params, tries = 12) {
      let last;
      for (let i = 0; i < tries; i++) {
        const wait = next - Date.now();
        next = Math.max(Date.now(), next) + gap;
        if (wait > 0) await sleep(wait);
        stats[counter]++;
        try { const res = await post(url, method, params); if (gap > minGap) gap = Math.max(minGap, gap - 20); return res; }
        catch (e) { last = e; if (e.limited) { stats.limited++; gap = Math.min(2500, Math.max(gap, 100) + 150); await sleep(1500 * (i + 1)); } else await sleep(1000 * (i + 1)); }
      }
      throw last;
    };
  }
  const official = limited(OFFICIAL, 900, "official");
  const heavy = customRpc() ? limited(customRpc(), Math.max(0, +process.env.BALEEN_SOL_GAP_MS || 120), "heavy") : null;
  async function publicnode(method, params) {
    stats.publicnode++;
    try { return await post(PUBLICNODE, method, params); } catch { return null; }
  }
  return { official, heavy, publicnode, stats };
}

/** Все подписи по адресу, от старых к новым. until — уже известная подпись: читать только новее неё. */
export async function signatures(sol, address, until) {
  let before;
  const out = [];
  for (;;) {
    const r = await sol.official("getSignaturesForAddress", [address, { limit: 1000, ...(before ? { before } : {}), ...(until ? { until } : {}) }]);
    out.push(...r);
    if (r.length < 1000) break;
    before = r[r.length - 1].signature;
  }
  return out.reverse();
}

const TX_OPTS = { maxSupportedTransactionVersion: 1, encoding: "jsonParsed" };

/** Выжимка транзакции: изменения балансов токенов по (владелец, mint) и нативного SOL по счетам, подписанты. */
export function digest(sig, tx) {
  const d = new Map();
  for (const [arr, sign] of [[tx.meta.preTokenBalances, -1n], [tx.meta.postTokenBalances, 1n]]) {
    for (const b of arr || []) {
      const k = b.owner + "|" + b.mint + "|" + b.uiTokenAmount.decimals;
      d.set(k, (d.get(k) || 0n) + sign * BigInt(b.uiTokenAmount.amount));
    }
  }
  const tok = [];
  for (const [k, v] of d) { if (v === 0n) continue; const [o, m, dec] = k.split("|"); tok.push([o, m, Number(v) / 10 ** Number(dec)]); }
  const keys = tx.transaction.message.accountKeys.map((a) => a.pubkey ?? a);
  const signers = tx.transaction.message.accountKeys.filter((a) => a.signer).map((a) => a.pubkey);
  const sol = [];
  for (let i = 0; i < keys.length; i++) { const v = (tx.meta.postBalances[i] - tx.meta.preBalances[i]) / 1e9; if (Math.abs(v) > 0.005) sol.push([keys[i], +v.toFixed(6)]); }
  // токен-счета транзакции [счёт, владелец, mint]: по ним дозагружаются переводы, не упоминающие адрес токена
  const acc = new Map();
  for (const b of [...(tx.meta.preTokenBalances || []), ...(tx.meta.postTokenBalances || [])]) acc.set(keys[b.accountIndex], [keys[b.accountIndex], b.owner, b.mint]);
  return { sig, slot: tx.slot, t: tx.blockTime, signers, tok, sol, acc: [...acc.values()] };
}

/**
 * Кэш транзакций токена. since / until (секунды эпохи) — окно расчёта: записи вне него не держатся в памяти
 * (у крупного токена весь кэш не помещается в кучу).
 */
export function readCache(mint, { since = null, until = null, file = cachePath(mint) } = {}) {
  const m = new Map();
  if (existsSync(file)) forEachLine(file, (line) => {
    try {
      const r = JSON.parse(line);
      if ((since != null && r.t < since) || (until != null && r.t >= until)) return;
      m.set(r.sig, r);
    } catch { /* оборванная строка при остановке */ }
  });
  return m;
}

/**
 * Простая инструкция transfer не упоминает адрес токена, и такой перевод не попадает в список подписей по этому адресу.
 * Признак: восстановленный по истории баланс владельца не равен балансу на цепи (chain: владелец → баланс). Для таких
 * владельцев читаются подписи их токен-счетов и дозагружаются неизвестные транзакции, пока расхождения не кончатся.
 */
export async function repairHistory(sol, mint, cache, chain, { log = () => {}, rounds = 5, progress = nullProgress() } = {}) {
  const triedAccounts = new Set(), probed = new Map();
  let added = 0;
  const mismatched = () => {
    const bal = new Map();
    for (const r of cache.values()) for (const [o, m, v] of r.tok) if (m === mint) bal.set(o, (bal.get(o) || 0) + v);
    const out = [];
    for (const o of new Set([...bal.keys(), ...chain.keys()])) { const d = (bal.get(o) || 0) - (chain.get(o) || 0); if (Math.abs(d) > 0.01) out.push([o, d]); }
    return out.sort((a, b) => b[1] - a[1]); // сначала те, у кого в расчёте лишнее: пропущен их исходящий перевод
  };
  let bad = mismatched();
  for (let round = 0; round < rounds && bad.length; round++) {
    let gained = 0;
    log({ repair_round: round + 1, mismatched_owners: bad.length });
    let k = 0;
    for (const [owner] of bad.slice(0, 40)) {
      progress.checkpoint();
      progress.set("repair", { done: k++, total: Math.min(40, bad.length), note: `round ${round + 1}, owners differing ${bad.length}, loaded additionally ${added}` });
      const records = [...cache.values()].filter((r) => r.tok.some(([o, m]) => o === owner && m === mint)).sort((a, b) => b.slot - a.slot).slice(0, 60);
      const accounts = new Set();
      for (const r of records) {
        let acc = r.acc ?? probed.get(r.sig);
        if (!acc) { const tx = await sol.official("getTransaction", [r.sig, TX_OPTS]); acc = digest(r.sig, tx).acc; probed.set(r.sig, acc); }
        for (const [a, o, m] of acc) if (o === owner && m === mint) accounts.add(a);
      }
      for (const a of accounts) {
        if (triedAccounts.has(a)) continue;
        triedAccounts.add(a);
        for (const s of await signatures(sol, a)) {
          if (s.err || cache.has(s.signature)) continue;
          const tx = await sol.official("getTransaction", [s.signature, TX_OPTS]);
          const r = digest(s.signature, tx);
          cache.set(r.sig, r);
          appendFileSync(cachePath(mint), JSON.stringify(r) + "\n");
          added++; gained++;
        }
      }
    }
    bad = mismatched();
    if (!gained) break;
  }
  log({ repair_added: added, accounts_checked: triedAccounts.size, still_mismatched: bad.length });
  return { added, bad };
}

/**
 * Список подписей по адресу токена от старых к новым с сохранением на диск (sigsPath): обрыв продолжает с места остановки,
 * а следующий запуск дочитывает только новые. sinceSec — окно истории: старше этого времени не читать.
 * launchSec — срез с запуска: только первые launchSec секунд от первой подписи (out.since и out.until — его границы).
 * Строки файла: {"o":[[подпись, слот, время, ошибка 0|1], …]} — страница вглубь (от новых к старым),
 * {"end": sinceSec | 0} — дошли до окна (0 — до начала истории), {"n":[…]} — новые подписи поверх уже известных.
 */
export async function listSignatures(sol, mint, { sinceSec = null, launchSec = null, progress = nullProgress(), file = sigsPath(mint) } = {}) {
  const olds = [], news = [];
  let end = null;
  if (existsSync(file)) forEachLine(file, (line) => {
    let r; try { r = JSON.parse(line); } catch { return; } // оборванная строка при остановке
    if (r.o) olds.push(...r.o); else if (r.n) news.push(r.n); else if ("end" in r) end = r.end;
  });
  const reached = () => end === 0 || (end != null && sinceSec != null && end <= sinceSec);
  const count = () => olds.length + news.reduce((n, c) => n + c.length, 0);
  progress.start("signatures", { note: olds.length ? "resuming from saved " + count() : null });
  const page = (r) => r.map((s) => [s.signature, s.slot, s.blockTime ?? 0, s.err ? 1 : 0]);
  if (!reached()) {
    let before = olds.length ? olds[olds.length - 1][0] : undefined;
    for (;;) {
      progress.checkpoint();
      const r = await (sol.heavy ?? sol.official)("getSignaturesForAddress", [mint, { limit: 1000, ...(before ? { before } : {}) }]);
      const p = page(r);
      if (p.length) { appendFileSync(file, JSON.stringify({ o: p }) + "\n"); olds.push(...p); }
      const last = p[p.length - 1];
      progress.set("signatures", { done: count(), note: last ? "reached " + day(last[2]) : null });
      if (r.length < 1000) { end = 0; break; }
      if (sinceSec != null && last[2] < sinceSec) { end = sinceSec; break; }
      before = last[0];
    }
    appendFileSync(file, JSON.stringify({ end }) + "\n");
  }
  const top = news.length ? news[news.length - 1][0][0] : olds[0]?.[0];
  /* срезу с запуска новые подписи не нужны, если сохранённый список уже уходит за его конец */
  const first = olds.length ? olds[olds.length - 1][2] : 0;
  const newest = news.length ? news[news.length - 1][0][2] : olds[0]?.[2] ?? 0;
  const covered = launchSec != null && first > 0 && newest >= first + launchSec;
  if (top && !covered) {
    const chunk = [];
    let before;
    for (;;) {
      progress.checkpoint();
      const r = await sol.official("getSignaturesForAddress", [mint, { limit: 1000, until: top, ...(before ? { before } : {}) }]);
      chunk.push(...page(r));
      if (r.length < 1000) break;
      before = r[r.length - 1].signature;
    }
    if (chunk.length) { appendFileSync(file, JSON.stringify({ n: chunk }) + "\n"); news.push(chunk); }
  }
  const newestFirst = [...[...news].reverse().flat(), ...olds];
  const started = launchSec != null ? newestFirst.findLast((r) => r[2] > 0)?.[2] ?? null : null;
  const until = started != null ? started + launchSec : null;
  const out = [];
  for (let k = newestFirst.length - 1; k >= 0; k--) {
    const [signature, slot, blockTime, err] = newestFirst[k];
    if (sinceSec != null && blockTime < sinceSec) continue;
    if (until != null && blockTime >= until) continue;
    out.push({ signature, slot, blockTime, err: err ? true : null });
  }
  progress.done("signatures", (sinceSec != null ? "since " + day(sinceSec) + ": " : until != null ? "until " + day(until) + ": " : "") + out.length);
  out.since = started;
  out.until = until;
  // токен моложе окна: дошли до первой подписи, и она не старше начала окна — окно ничего не отрезает
  const oldest = olds.length ? olds[olds.length - 1][2] : 0;
  out.uncut = end === 0 && (sinceSec == null || (oldest > 0 && oldest >= sinceSec));
  return out;
}

/**
 * Докачивает историю токена. Возвращает {order, byId, missing, failed}. sinceSec — окно истории (секунды эпохи):
 * транзакции старше не нужны. progress — ход задачи (src/jobs.mjs): этапы signatures и transactions.
 */
export async function loadHistory(mint, { log = () => {}, sinceSec = null, launchSec = null, progress = nullProgress(), officialWorkers = 3 } = {}) {
  mkdirSync(fileURLToPath(new URL("../data/solana/", import.meta.url)), { recursive: true });
  const sol = makeSolana();
  const all = await listSignatures(sol, mint, { sinceSec, launchSec, progress });
  const good = all.filter((s) => !s.err);
  const until = all.until;
  const cache = readCache(mint, { since: sinceSec, until });
  let todo = good.filter((s) => !cache.has(s.signature));
  log({ signatures: all.length, successful: good.length, cached: cache.size, to_load: todo.length });
  progress.start("transactions", { total: todo.length, note: cache.size ? "already cached " + cache.size : null });
  const t0 = Date.now();
  let done = 0, failed = 0, viaFast = 0, j = 0;
  const slow = [];
  const save = (sig, tx) => { const r = digest(sig, tx); cache.set(sig, r); appendFileSync(cachePath(mint), JSON.stringify(r) + "\n"); };
  const note = () => {
    done++;
    if (done % 100 === 0) log({ loaded: done, of: todo.length, min: +((Date.now() - t0) / 60000).toFixed(1), ...sol.stats });
    progress.set("transactions", { done, note: `fast node ${viaFast}, official ${done - viaFast}, queued for the official ${slow.length - j}` + (failed ? `, failed ${failed}` : "") });
  };
  // 0) свой узел с getTransactionsForAddress (Helius): сто полных транзакций за запрос вместо одной; недогруженное доберут узлы ниже
  if (sol.heavy && todo.length > 200) {
    const want = new Set(todo.map((s) => s.signature));
    let token = null, bulk = 0;
    try {
      for (;;) {
        progress.checkpoint();
        const r = await sol.heavy("getTransactionsForAddress", [mint, { limit: 100, transactionDetails: "full", ...TX_OPTS, sortOrder: "asc",
          filters: { status: "succeeded", ...(sinceSec != null ? { blockTime: { gte: sinceSec } } : until != null ? { blockTime: { lt: until } } : {}) }, ...(token ? { paginationToken: token } : {}) }]);
        for (const tx of r?.data ?? []) {
          const sig = tx.transaction?.signatures?.[0];
          if (sig && want.has(sig) && !cache.has(sig)) { save(sig, tx); bulk++; note(); }
        }
        token = r?.paginationToken;
        if (!token || !r?.data?.length) break;
      }
    } catch (e) {
      if (e.cancelled) throw e;
      log({ bulk_error: String(e.message || e).slice(0, 120), loaded: bulk }); // дальше по одной транзакции, как обычно
    }
    log({ bulk: bulk });
    todo = good.filter((s) => !cache.has(s.signature));
  }
  // 1) быстрый узел: что отдаст (свежие и часть старых); пустой ответ уходит в очередь официального
  let i = 0;
  const fast = Array.from({ length: 4 }, async () => {
    while (i < todo.length && !progress.cancelled) {
      const s = todo[i++];
      const tx = await sol.publicnode("getTransaction", [s.signature, TX_OPTS]);
      if (tx) { save(s.signature, tx); viaFast++; note(); } else { sol.stats.publicnodeEmpty++; slow.push(s); }
      await sleep(120);
    }
  });
  // 2) официальный узел параллельно разбирает очередь в своём темпе: несколько запросов в полёте, интервал между ними держит official()
  let fastDone = false;
  const official = Array.from({ length: officialWorkers }, async () => {
    for (;;) {
      if (progress.cancelled) break;
      if (j >= slow.length) { if (fastDone) break; await sleep(500); continue; }
      const s = slow[j++];
      try { const tx = await sol.official("getTransaction", [s.signature, TX_OPTS]); if (tx) { save(s.signature, tx); note(); } else failed++; }
      catch (e) { failed++; log({ error: String(e.message).slice(0, 100), sig: s.signature.slice(0, 16) }); }
    }
  });
  await Promise.all(fast);
  fastDone = true;
  await Promise.all(official);
  progress.checkpoint();
  const missing = good.filter((s) => !cache.has(s.signature)).length;
  log({ finished: true, loaded: done, failed, missing, min: +((Date.now() - t0) / 60000).toFixed(1), ...sol.stats });
  progress.done("transactions", `loaded ${done}` + (missing ? `, missing ${missing}` : ""));
  return { order: good.map((s) => s.signature), byId: cache, missing, failed, since: sinceSec ?? all.since, until, uncut: all.uncut };
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  await loadHistory(process.argv[2], { log: (o) => console.log(new Date().toISOString().slice(11, 19), JSON.stringify(o)) });
}
