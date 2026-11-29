// Загрузка истории SPL-токена с бесплатных узлов Solana с продолжением с места остановки.
// Узел не отдаёт журнал пачкой: сначала список подписей по адресу токена, затем каждая транзакция отдельно.
// Хранится не транзакция, а выжимка (изменения балансов по владельцам) в data/solana/<mint>.jsonl — временный кэш, чтобы
// не качать историю повторно; его можно удалить, тогда загрузка начнётся заново.
import { readFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const OFFICIAL = "https://api.mainnet-beta.solana.com";
export const PUBLICNODE = "https://solana-rpc.publicnode.com";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const cachePath = (mint) => fileURLToPath(new URL(`../data/solana/${mint}.jsonl`, import.meta.url));

export function makeSolana() {
  const stats = { official: 0, publicnode: 0, limited: 0, publicnodeEmpty: 0 };
  let officialNext = 0, gap = 900;
  async function post(url, method, params) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30000) });
    if (r.status === 429) { const e = new Error("429"); e.limited = true; throw e; }
    const j = await r.json();
    if (j.error) { const e = new Error(j.error.message); e.limited = /too many/i.test(j.error.message); throw e; }
    return j.result;
  }
  /** Официальный узел: не чаще одного запроса за gap мс; при отказе пауза растёт. */
  async function official(method, params, tries = 12) {
    let last;
    for (let i = 0; i < tries; i++) {
      const wait = officialNext - Date.now();
      officialNext = Math.max(Date.now(), officialNext) + gap;
      if (wait > 0) await sleep(wait);
      stats.official++;
      try { const res = await post(OFFICIAL, method, params); if (gap > 900) gap = Math.max(900, gap - 20); return res; }
      catch (e) { last = e; if (e.limited) { stats.limited++; gap = Math.min(2500, gap + 150); await sleep(1500 * (i + 1)); } else await sleep(1000 * (i + 1)); }
    }
    throw last;
  }
  async function publicnode(method, params) {
    stats.publicnode++;
    try { return await post(PUBLICNODE, method, params); } catch { return null; }
  }
  return { official, publicnode, stats };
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

export function readCache(mint) {
  const p = cachePath(mint);
  const m = new Map();
  if (existsSync(p)) for (const line of readFileSync(p, "utf8").split("\n")) { if (!line) continue; try { const r = JSON.parse(line); m.set(r.sig, r); } catch { /* оборванная строка при остановке */ } }
  return m;
}

/**
 * Простая инструкция transfer не упоминает адрес токена, и такой перевод не попадает в список подписей по этому адресу.
 * Признак: восстановленный по истории баланс владельца не равен балансу на цепи (chain: владелец → баланс). Для таких
 * владельцев читаются подписи их токен-счетов и дозагружаются неизвестные транзакции, пока расхождения не кончатся.
 */
export async function repairHistory(sol, mint, cache, chain, { log = () => {}, rounds = 5 } = {}) {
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
    let progress = 0;
    log({ repair_round: round + 1, mismatched_owners: bad.length });
    for (const [owner] of bad.slice(0, 40)) {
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
          added++; progress++;
        }
      }
    }
    bad = mismatched();
    if (!progress) break;
  }
  log({ repair_added: added, accounts_checked: triedAccounts.size, still_mismatched: bad.length });
  return { added, bad };
}

/** Докачивает историю токена. Возвращает {order, byId, missing, failed}. */
export async function loadHistory(mint, { log = () => {} } = {}) {
  mkdirSync(fileURLToPath(new URL("../data/solana/", import.meta.url)), { recursive: true });
  const sol = makeSolana();
  const all = await signatures(sol, mint);
  const good = all.filter((s) => !s.err);
  const cache = readCache(mint);
  const todo = good.filter((s) => !cache.has(s.signature));
  log({ signatures: all.length, successful: good.length, cached: cache.size, to_load: todo.length });
  const t0 = Date.now();
  let done = 0, failed = 0;
  const save = (sig, tx) => { const r = digest(sig, tx); cache.set(sig, r); appendFileSync(cachePath(mint), JSON.stringify(r) + "\n"); };
  const note = () => { done++; if (done % 100 === 0) log({ loaded: done, of: todo.length, min: +((Date.now() - t0) / 60000).toFixed(1), ...sol.stats }); };
  const slow = [];
  // 1) быстрый узел: что отдаст (свежие и часть старых); пустой ответ уходит в очередь официального
  let i = 0;
  const fast = Array.from({ length: 4 }, async () => {
    while (i < todo.length) {
      const s = todo[i++];
      const tx = await sol.publicnode("getTransaction", [s.signature, TX_OPTS]);
      if (tx) { save(s.signature, tx); note(); } else { sol.stats.publicnodeEmpty++; slow.push(s); }
      await sleep(120);
    }
  });
  // 2) официальный узел параллельно разбирает очередь в своём темпе
  let j = 0, fastDone = false;
  const official = (async () => {
    for (;;) {
      if (j >= slow.length) { if (fastDone) break; await sleep(500); continue; }
      const s = slow[j++];
      try { const tx = await sol.official("getTransaction", [s.signature, TX_OPTS]); if (tx) { save(s.signature, tx); note(); } else failed++; }
      catch (e) { failed++; log({ error: String(e.message).slice(0, 100), sig: s.signature.slice(0, 16) }); }
    }
  })();
  await Promise.all(fast);
  fastDone = true;
  await official;
  const missing = good.filter((s) => !cache.has(s.signature)).length;
  log({ finished: true, loaded: done, failed, missing, min: +((Date.now() - t0) / 60000).toFixed(1), ...sol.stats });
  return { order: good.map((s) => s.signature), byId: cache, missing, failed };
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  await loadHistory(process.argv[2], { log: (o) => console.log(new Date().toISOString().slice(11, 19), JSON.stringify(o)) });
}
