// Сборка и обновление позиций SPL-токена: докачка истории, расчёт, сверка балансов с цепью, запись в хранилище.
import { fileURLToPath } from "node:url";
import { loadHistory, makeSolana, repairHistory } from "./solana-load.mjs";
import { runSolana, findVenues, onCurve, USDC, WSOL } from "./solana-stream.mjs";
import { linearRate, exportRows, newState, stateFromRows, MINUTE_KEEP_MS } from "./stream.mjs";
import { changedRows } from "./store.mjs";
import { nullProgress } from "./jobs.mjs";
import { makeQueue } from "./one-at-a-time.mjs";
import { ethUsdCoinbase } from "./price.mjs";
import { quoteTokenUsd } from "./quote-series.mjs";
import { refreshPoolFee } from "./solana-fee.mjs";

const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];

/** Часовые ряды курсов: SOL из свечей Coinbase и котировки из GeckoTerminal. Возвращает {sol, quotes: {mint: series}}. */
/** partial — срезу с запуска: пул курса котировки может быть моложе токена; сделки до его первых свечей остаются без цены. */
export async function rateSeries(t, fromMs, { partial = false } = {}) {
  const sol = await ethUsdCoinbase(fromMs - 7_200_000, Date.now(), root("data/sol-usd.json"), "SOL-USD");
  const quotes = {}, late = [];
  for (const [mint, q] of Object.entries(t.quotes ?? {})) {
    /* свечи отдаются страницами по 1000: токену старше 41 дня нужно несколько; кэш — чтобы не читать их заново каждый раз */
    const series = await quoteTokenUsd({ network: "solana", geckoPool: q.geckoPool, fromMs, cachePath: root(`data/solana/quote-${q.geckoPool}.json`) });
    if (series[0][0] > fromMs) {
      if (!partial) throw new Error(`${q.name} candles start later than the token's first trade`);
      late.push({ mint, name: q.name, from: series[0][0] });
    }
    quotes[mint] = series;
  }
  return { sol, quotes, late };
}

/** Курс токена в долларах по рядам rateSeries: usdOf(mint, ms) или null для незнакомого. */
export function usdFromSeries({ sol, quotes }) {
  const sources = new Map([[USDC, () => 1]]);
  sources.set(WSOL, linearRate(sol));
  for (const [mint, series] of Object.entries(quotes)) {
    const lin = linearRate(series), last = series[series.length - 1];
    // свеча текущего часа может ещё не появиться: не дольше трёх часов держим последнюю цену
    // до первой свечи курса нет (бывает только у среза): такая сделка остаётся без цены
    sources.set(mint, (ms) => (ms <= series[0][0] ? null : ms >= last[0] && ms < last[0] + 3 * 3_600_000 ? last[1] : lin(ms)));
  }
  return (mint, ms) => (sources.has(mint) ? sources.get(mint)(ms) : null);
}

export async function rates(t, fromMs, opts) {
  const series = await rateSeries(t, fromMs, opts);
  const usdOf = usdFromSeries(series);
  usdOf.late = series.late;
  return usdOf;
}

/** Балансы всех владельцев на цепи одним запросом (по обеим программам токенов). */
export async function chainBalances(sol, mint) {
  const ABC = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const b58 = (buf) => { let n = BigInt("0x" + buf.toString("hex")), s = ""; while (n > 0n) { s = ABC[Number(n % 58n)] + s; n /= 58n; } for (const x of buf) { if (x) break; s = "1" + s; } return s; };
  const out = new Map();
  const info = await sol.official("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  const program = info.value.owner;
  if (!TOKEN_PROGRAMS.includes(program)) throw new Error("unknown token program " + program);
  const filters = [{ memcmp: { offset: 0, bytes: mint } }, ...(program === TOKEN_PROGRAMS[0] ? [{ dataSize: 165 }] : [])];
  const accounts = await sol.official("getProgramAccounts", [program, { encoding: "base64", dataSlice: { offset: 32, length: 40 }, filters }]);
  for (const a of accounts) {
    const d = Buffer.from(a.account.data[0], "base64");
    const owner = b58(d.subarray(0, 32)), v = Number(d.readBigUInt64LE(32)) / 10 ** info.value.data.parsed.info.decimals;
    out.set(owner, (out.get(owner) || 0) + v);
  }
  return out;
}

/** Этапы расчёта Solana для журнала задач (src/jobs.mjs). */
export const SOLANA_STEPS = [
  ["queue", "Waiting for other Solana tokens"],
  ["signatures", "Token signature list", "signatures"],
  ["transactions", "Loading transactions", "transactions"],
  ["balances", "On-chain balances"],
  ["repair", "Loading missed transfers", "owners"],
  ["compute", "Computing positions", "transactions"],
  ["save", "Saving to the database"],
];

/**
 * Окно истории токена: historyDays в настройках — считать только последние N дней (у токена с бурным запуском полная
 * история с бесплатных узлов грузится сутками). Начало окна запоминается при первом расчёте и не ползёт каждые 10 минут;
 * меняется, только если администратор поменял число дней. null — вся история.
 */
async function historyWindow(t, store) {
  const days = +t.historyDays || 0;
  if (!days) return null;
  const prev = await store.getMeta(t.address, "window");
  if (prev?.days === days && prev.since) return prev;
  return { days, since: Math.floor(Date.now() / 1000 - days * 86400) };
}

/**
 * Что запомнить про окно. asked — окно из настроек (historyWindow), prev — записанное раньше.
 * unused — считается вся история: токен моложе окна или окно убрано из настроек. Это тоже записывается: пустое значение
 * хранилище не пишет, старая запись осталась бы, и каждый прогон видел бы «окно изменилось» и считал всё с начала.
 * Начало окна при этом сохраняется, чтобы оно не отсчиталось заново от сегодняшнего дня и не обрезало историю.
 */
export function windowMeta({ slice, h, asked, prev }) {
  if (slice) return { first: slice, since: h.since, until: h.until };
  if (asked) return { days: asked.days, since: asked.since, ...(h.uncut ? { unused: true } : {}) };
  return prev ? { unused: true } : null;
}
export const sameWindow = (a, b) => ["first", "days", "since", "until", "unused"].every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));

/**
 * Остатки на начало окна: баланс на цепи сейчас минус всё, что пришло и ушло внутри окна. Положительный остаток
 * входит в расчёт одной записью-«открытием» на начало окна без цены: себестоимость купленного раньше окна неизвестна.
 */
export function openingRecord(records, chain, { mint, venues, since }) {
  const delta = new Map();
  for (const r of records) for (const [o, m, v] of r.tok) if (m === mint) delta.set(o, (delta.get(o) || 0) + v);
  const tok = [];
  for (const [owner, bal] of chain) {
    if (venues.has(owner)) continue;
    const open = bal - (delta.get(owner) || 0);
    if (open > 0.01) tok.push([owner, mint, open]);
  }
  return tok.length ? { sig: "opening:" + since, slot: (records[0]?.slot ?? 1) - 1, t: since, signers: [], tok, sol: [], opening: true } : null;
}

const queue = makeQueue();
/** Сколько секунд идёт расчёт Solana: дочитка по таймеру не встаёт за долгим, а пропускает проход. */
export const solanaBusySec = () => queue.busySec();

export async function refreshSolana(t, store, opts = {}) {
  const progress = opts.progress ?? nullProgress();
  progress.plan(SOLANA_STEPS);
  let waited = false;
  return queue.run(() => {
    progress.checkpoint();
    if (waited) progress.done("queue"); else progress.skip("queue");
    return compute(t, store, { ...opts, progress });
  }, { onWait: () => { waited = true; progress.start("queue"); }, cancelled: () => progress.cancelled });
}

async function compute(t, store, { log = () => {}, progress }) {
  const t0 = Date.now();
  /* срез с запуска (launchDays) — только для разбора: считается один раз, не обновляется и с цепью не сверяется */
  const slice = +t.launchDays || 0;
  if (slice && (await store.cursor(t.address)) != null && (await store.getMeta(t.address, "window"))?.first === slice) return { mode: "frozen", sec: 0 };
  let win = slice ? null : await historyWindow(t, store);
  const h = await loadHistory(t.address, { log: (o) => log(JSON.stringify(o)), sinceSec: win?.since ?? null, launchSec: slice ? slice * 86400 : null, progress });
  // токен моложе окна: история прочитана с самого начала, окно ничего не отрезает — считаем как полную (с дозагрузкой и ценами входа)
  const asked = win;
  if (win && h.uncut) { log(JSON.stringify({ window: "not needed", days: win.days, note: "token is younger than the window" })); win = null; }
  // с дырой в истории LIFO молча даст неверные числа: считать только полную
  if (h.missing) throw new Error(`transactions not loaded: ${h.missing}. Run the update again, loading will continue`);
  const sol = makeSolana();
  let chain = new Map();
  if (slice) progress.skip("balances", "slice: the chain shows only the current balances");
  else {
    progress.start("balances");
    chain = await chainBalances(sol, t.address);
    progress.done("balances", "owners on chain " + chain.size);
  }
  // переводы, не упоминающие адрес токена, дозагружаются по токен-счетам тех, у кого баланс не сходится с цепью;
  // в окне истории расхождение ожидаемо (остатки с прошлого), его закрывает запись-открытие, а не дозагрузка
  let repair = { added: 0, bad: [] };
  if (slice) progress.skip("repair", "slice: nothing to compare the balances with");
  else if (win) progress.skip("repair", `window ${win.days} d: balances at the start of the window have no price`);
  else {
    progress.start("repair");
    repair = await repairHistory(sol, t.address, h.byId, chain, { log: (o) => log(JSON.stringify(o)), progress });
    progress.done("repair", `loaded additionally ${repair.added}, differing ${repair.bad.length}`);
  }
  // порядок: по слоту; внутри слота транзакции из списка по адресу токена сохраняют свой порядок
  const rank = new Map(h.order.map((sig, i) => [sig, i]));
  const records = [...h.byId.values()].filter((r) => !win || r.t >= win.since)
    .sort((a, b) => a.slot - b.slot || (rank.get(a.sig) ?? Infinity) - (rank.get(b.sig) ?? Infinity));
  if (!records.length) throw new Error(win ? `the token has no transactions in the last ${win.days} d` : "the token has no transactions");
  const order = records.map((r) => r.sig);
  const known = (await store.getMeta(t.address, "venues")) ?? [];
  const { venues } = findVenues(records, t.address, known);
  const newVenue = [...venues].some((v) => !known.includes(v));
  // новая площадка меняет смысл прошлых транзакций, поэтому тогда пересчёт с начала
  // дозагруженная старая транзакция тоже меняет прошлое
  // смена окна истории тоже: меняются остатки на его начало
  const prevWindow = (await store.getMeta(t.address, "window")) ?? null;
  const winMeta = windowMeta({ slice, h, asked, prev: prevWindow });
  const winChanged = !sameWindow(prevWindow, winMeta);
  const lastSig = newVenue || repair.added || winChanged ? null : await store.getMeta(t.address, "lastSig");
  const start = lastSig ? order.indexOf(lastSig) + 1 : 0;
  const full = start <= 0;
  const stored = full ? [] : await store.loadPositions(t.address);
  const st = full ? newState() : stateFromRows(stored, await store.cursor(t.address));
  if (!full) {
    st.last = (await store.getMeta(t.address, "last")) ?? undefined;
    for (const [hh, o, hi, lo, c] of (await store.getMeta(t.address, "ohlc")) ?? []) st.ohlc.set(hh, [o, hi, lo, c]);
    st.links = await store.loadLinks(t.address);
  }
  const usdOf = await rates(t, records[0].t * 1000, { partial: !!slice });
  const noRate = usdOf.late.map((q) => `no ${q.name} rate before ${new Date(q.from).toISOString().slice(0, 10)}`).join(", ");
  if (noRate) log(JSON.stringify({ unpriced_period: noRate }));
  if (!full) {
    const minutes = await store.getMeta(t.address, "ohlc1m");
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
  const opening = full && win ? openingRecord(records, chain, { mint: t.address, venues, since: win.since }) : null;
  if (opening) { todo.unshift(opening); records.unshift(opening); }
  progress.start("compute", { total: todo.length, note: opening ? `balances at the start of the window: ${opening.tok.length} owners` : full ? "from the start" : "new transactions" });
  const stats = await runSolana(st, todo, { mint: t.address, venues, usdOf, progress });
  progress.done("compute", `positions ${st.stacks?.size ?? ""}`.trim() + (noRate ? "; " + noRate : ""));
  progress.start("save");
  const all = exportRows(st, t), rows = changedRows(all, stored); // пишутся только изменившиеся позиции
  const slot = records[records.length - 1].slot;
  // сверка восстановленных балансов с цепью по всем владельцам: и держателям, и вышедшим, и площадкам
  const total = new Map();
  for (const r of records) for (const [o, m, v] of r.tok) if (m === t.address) total.set(o, (total.get(o) || 0) + v);
  let holders = 0, matched = 0;
  for (const [owner, v] of chain) if (v > 0.001 && !venues.has(owner)) { holders++; if (Math.abs((total.get(owner) || 0) - v) < 0.01) matched++; }
  const diff = repair.bad.map(([o, d]) => [o, Math.round(chain.get(o) || 0), Math.round((chain.get(o) || 0) + d)]);
  const verify = slice ? null : { at: Date.now(), owners: new Set([...total.keys(), ...chain.keys()]).size, holders, matched, differ: diff.length, examples: diff.slice(0, 8) };

  // одной записью: старые данные при полном пересчёте удаляются только вместе с появлением новых, обрыв оставляет всё как было
  await store.saveState(t, { rows, block: slot, links: st.links, replace: full, meta: {
    last: st.last,
    ohlc: [...st.ohlc.entries()].sort((a, b) => a[0] - b[0]).map(([k, c]) => [k, ...c]),
    ohlc1m: [...st.ohlc1m.entries()].map(([k, c]) => [k, ...c]),
    venues: [...venues],
    lastSig: order[order.length - 1],
    verify,
    window: winMeta,
  } });
  await refreshPoolFee(t, store, { newVenue, log });
  progress.done("save", "rows " + all.length + ", written " + rows.length);
  const res = { mode: full ? "full" : "incremental", ...(winMeta && !winMeta.unused ? { window: winMeta } : {}), transactions: todo.length, sec: +((Date.now() - t0) / 1000).toFixed(1), venues: [...venues], ...stats, rows: all.length, written: rows.length,
    holders_positive: all.filter((r) => r.remaining > 0.001).length, programHolders: all.filter((r) => r.remaining > 0.001 && !onCurve(r.wallet)).length, verify };
  log(JSON.stringify(res));
  return res;
}
