// Сборка и обновление позиций SPL-токена: докачка истории, расчёт, сверка балансов с цепью, запись в хранилище.
import { fileURLToPath } from "node:url";
import { loadHistory, makeSolana, repairHistory } from "./solana-load.mjs";
import { runSolana, findVenues, onCurve, USDC, WSOL } from "./solana-stream.mjs";
import { linearRate, exportRows, newState, stateFromRows, MINUTE_KEEP_MS } from "./stream.mjs";
import { ethUsdCoinbase } from "./price.mjs";

const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];

/** Часовые свечи котировки в долларах из GeckoTerminal: [[мс открытия, цена открытия]]. */
async function geckoHours(pool) {
  const r = await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/hour?limit=1000&currency=usd&token=base`, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error("GeckoTerminal HTTP " + r.status);
  const list = (await r.json()).data.attributes.ohlcv_list;
  return list.map(([t, open]) => [t * 1000, open]).sort((a, b) => a[0] - b[0]);
}

/** Часовые ряды курсов: SOL из свечей Coinbase и котировки из GeckoTerminal. Возвращает {sol, quotes: {mint: series}}. */
export async function rateSeries(t, fromMs) {
  const sol = await ethUsdCoinbase(fromMs - 7_200_000, Date.now(), root("data/sol-usd.json"), "SOL-USD");
  const quotes = {};
  for (const [mint, q] of Object.entries(t.quotes ?? {})) {
    const series = await geckoHours(q.geckoPool);
    if (series[0][0] > fromMs) throw new Error(`свечи ${q.name} начинаются позже первой сделки токена`);
    quotes[mint] = series;
  }
  return { sol, quotes };
}

/** Курс токена в долларах по рядам rateSeries: usdOf(mint, ms) или null для незнакомого. */
export function usdFromSeries({ sol, quotes }) {
  const sources = new Map([[USDC, () => 1]]);
  sources.set(WSOL, linearRate(sol));
  for (const [mint, series] of Object.entries(quotes)) {
    const lin = linearRate(series), last = series[series.length - 1];
    // свеча текущего часа может ещё не появиться: не дольше трёх часов держим последнюю цену
    sources.set(mint, (ms) => (ms >= last[0] && ms < last[0] + 3 * 3_600_000 ? last[1] : lin(ms)));
  }
  return (mint, ms) => (sources.has(mint) ? sources.get(mint)(ms) : null);
}

export async function rates(t, fromMs) {
  return usdFromSeries(await rateSeries(t, fromMs));
}

/** Балансы всех владельцев на цепи одним запросом (по обеим программам токенов). */
export async function chainBalances(sol, mint) {
  const ABC = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const b58 = (buf) => { let n = BigInt("0x" + buf.toString("hex")), s = ""; while (n > 0n) { s = ABC[Number(n % 58n)] + s; n /= 58n; } for (const x of buf) { if (x) break; s = "1" + s; } return s; };
  const out = new Map();
  const info = await sol.official("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  const program = info.value.owner;
  if (!TOKEN_PROGRAMS.includes(program)) throw new Error("неизвестная программа токена " + program);
  const filters = [{ memcmp: { offset: 0, bytes: mint } }, ...(program === TOKEN_PROGRAMS[0] ? [{ dataSize: 165 }] : [])];
  const accounts = await sol.official("getProgramAccounts", [program, { encoding: "base64", dataSlice: { offset: 32, length: 40 }, filters }]);
  for (const a of accounts) {
    const d = Buffer.from(a.account.data[0], "base64");
    const owner = b58(d.subarray(0, 32)), v = Number(d.readBigUInt64LE(32)) / 10 ** info.value.data.parsed.info.decimals;
    out.set(owner, (out.get(owner) || 0) + v);
  }
  return out;
}

export async function refreshSolana(t, store, { log = () => {} } = {}) {
  const t0 = Date.now();
  const h = await loadHistory(t.address, { log: (o) => log(JSON.stringify(o)) });
  // с дырой в истории LIFO молча даст неверные числа: считать только полную
  if (h.missing) throw new Error(`не загружено транзакций: ${h.missing}. Запустите обновление ещё раз, загрузка продолжится`);
  // переводы, не упоминающие адрес токена, дозагружаются по токен-счетам тех, у кого баланс не сходится с цепью
  const sol = makeSolana();
  const chain = await chainBalances(sol, t.address);
  const repair = await repairHistory(sol, t.address, h.byId, chain, { log: (o) => log(JSON.stringify(o)) });
  // порядок: по слоту; внутри слота транзакции из списка по адресу токена сохраняют свой порядок
  const rank = new Map(h.order.map((sig, i) => [sig, i]));
  const records = [...h.byId.values()].sort((a, b) => a.slot - b.slot || (rank.get(a.sig) ?? Infinity) - (rank.get(b.sig) ?? Infinity));
  const order = records.map((r) => r.sig);
  const known = store.getMeta(t.address, "venues") ?? [];
  const { venues } = findVenues(records, t.address, known);
  const newVenue = [...venues].some((v) => !known.includes(v));
  // новая площадка меняет смысл прошлых транзакций, поэтому тогда пересчёт с начала
  // дозагруженная старая транзакция тоже меняет прошлое
  const lastSig = newVenue || repair.added ? null : store.getMeta(t.address, "lastSig");
  const start = lastSig ? order.indexOf(lastSig) + 1 : 0;
  const full = start <= 0;
  const st = full ? newState() : stateFromRows(store.loadPositions(t.address), store.cursor(t.address));
  if (!full) {
    st.last = store.getMeta(t.address, "last") ?? undefined;
    for (const [hh, o, hi, lo, c] of store.getMeta(t.address, "ohlc") ?? []) st.ohlc.set(hh, [o, hi, lo, c]);
    st.links = store.loadLinks(t.address);
  }
  const usdOf = await rates(t, records[0].t * 1000);
  if (!full) {
    const minutes = store.getMeta(t.address, "ohlc1m");
    for (const [m, o, hi, lo, c] of minutes ?? []) st.ohlc1m.set(m, [o, hi, lo, c]);
    if (!minutes) {
      // один раз: минутные свечи из уже посчитанных транзакций последних суток, позиции чернового состояния отбрасываются
      const done = records.slice(0, start), since = done[done.length - 1].t * 1000 - MINUTE_KEEP_MS;
      const draft = newState();
      await runSolana(draft, done.filter((r) => r.t * 1000 >= since), { mint: t.address, venues, usdOf });
      st.ohlc1m = draft.ohlc1m;
    }
  }
  const todo = records.slice(full ? 0 : start);
  const stats = await runSolana(st, todo, { mint: t.address, venues, usdOf });
  const rows = exportRows(st, t);
  const slot = records[records.length - 1].slot;
  // сверка восстановленных балансов с цепью по всем владельцам: и держателям, и вышедшим, и площадкам
  const total = new Map();
  for (const r of records) for (const [o, m, v] of r.tok) if (m === t.address) total.set(o, (total.get(o) || 0) + v);
  let holders = 0, matched = 0;
  for (const [owner, v] of chain) if (v > 0.001 && !venues.has(owner)) { holders++; if (Math.abs((total.get(owner) || 0) - v) < 0.01) matched++; }
  const diff = repair.bad.map(([o, d]) => [o, Math.round(chain.get(o) || 0), Math.round((chain.get(o) || 0) + d)]);
  const verify = { at: Date.now(), owners: new Set([...total.keys(), ...chain.keys()]).size, holders, matched, differ: diff.length, examples: diff.slice(0, 8) };

  // одной записью: старые данные при полном пересчёте удаляются только вместе с появлением новых, обрыв оставляет всё как было
  store.atomic(() => {
    if (full) { store.db.prepare("delete from position where token = ?").run(t.address); store.db.prepare("delete from link where token = ?").run(t.address); }
    store.savePositions(t.address, rows, slot);
    store.saveLinks(t.address, st.links);
    if (st.last) store.setMeta(t.address, "last", st.last);
    store.setMeta(t.address, "ohlc", [...st.ohlc.entries()].sort((a, b) => a[0] - b[0]).map(([k, c]) => [k, ...c]));
    store.setMeta(t.address, "ohlc1m", [...st.ohlc1m.entries()].map(([k, c]) => [k, ...c]));
    store.setMeta(t.address, "venues", [...venues]);
    store.setMeta(t.address, "lastSig", order[order.length - 1]);
    store.setMeta(t.address, "verify", verify);
  });
  const res = { mode: full ? "full" : "incremental", transactions: todo.length, sec: +((Date.now() - t0) / 1000).toFixed(1), venues: [...venues], ...stats, rows: rows.length,
    holders_positive: rows.filter((r) => r.remaining > 0.001).length, programHolders: rows.filter((r) => r.remaining > 0.001 && !onCurve(r.wallet)).length, verify };
  log(JSON.stringify(res));
  return res;
}
