// Администратор: адреса кошельков из файла на сервере (data/admin.json: { "admins": ["0x…"] }). Через сайт этот файл
// не меняется. Вход тот же, что у посетителей: подпись сообщения; порог по остатку токена на администратора не действует.
import { readFileSync, existsSync } from "node:fs";
import { mineSummary } from "./my-wallets.mjs";
import { addToken, setVisible, removeToken, setHistoryDays, readRegistry, RegistryError } from "./registry.mjs";
import { makeJobs, makeMemoryJournal, makeProgress } from "./jobs.mjs";

/** Окно истории по умолчанию для нового токена Solana: полная история с бесплатных узлов у бурного запуска грузится сутками. */
export const DEFAULT_SOLANA_DAYS = 7;
import { chainOf, freeKey } from "./discover.mjs";

/** Адреса читаются при каждом обращении: смена администратора не требует перезапуска. */
export function adminList(file) {
  return () => {
    if (!existsSync(file)) return new Set();
    try { return new Set((JSON.parse(readFileSync(file, "utf8")).admins ?? []).map((a) => String(a).toLowerCase())); }
    catch { return new Set(); } // испорченный файл не должен открывать доступ
  };
}

/** Запросы на изменение принимаются только со своих страниц: JSON и Origin того же узла. */
export function sameSite(req) {
  if (!String(req.headers["content-type"] || "").startsWith("application/json")) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

async function readBody(req, limit = 16_384) {
  let body = "";
  for await (const chunk of req) { body += chunk; if (body.length > limit) throw new RegistryError("request too large"); }
  try { return JSON.parse(body || "{}") ?? {}; } catch { throw new RegistryError("JSON expected"); }
}

/* расчёты токенов с журналом задач: src/jobs.mjs */
export { makeJobs };

const sameAddress = (a, b) => (a.startsWith("0x") ? a.toLowerCase() === b.toLowerCase() : a === b);

/**
 * Добавление по одному адресу: поиск настроек идёт в фоне (бывает несколько минут), найденный токен добавляется
 * скрытым и сразу ставится на расчёт. discover(address) → { token без ключа, notes }.
 */
export function makeAdder(discover, { journal = makeMemoryJournal(), log = () => {} } = {}) {
  const pending = new Map(); // адрес → { address, startedAt, error }
  function start(address, ctx, { by = null, source = "admin", resumedFrom = null, attempt = 1, chain = null } = {}) {
    chainOf(address);
    if (Object.values(ctx.tokens()).some((t) => sameAddress(t.address, address))) throw new RegistryError("this address is already in the list");
    const id = address.startsWith("0x") ? address.toLowerCase() : address;
    const cur = pending.get(id);
    if (cur && !cur.error) return cur.done;
    const item = { address: id, startedAt: Date.now(), error: null, done: null, jobId: null };
    pending.set(id, item);
    /* поиск настроек — тоже задача журнала: после перезапуска он продолжится, а ошибка видна в «Задачах» */
    const opened = journal.create({ kind: "discover", address: id, source, requested_by: by, resumed_from: resumedFrom, attempt })
      .then(async (jobId) => {
        item.jobId = jobId;
        const p = makeProgress(journal, jobId, { log });
        await p.plan([["discover", "Settings discovery: pool, venues, quotes"], ["add", "Adding to the list"]]);
        await p.start("discover");
        return p;
      }).catch((e) => { log(JSON.stringify({ journal_error: String(e.message || e) })); return null; });
    const finish = async (patch) => { const p = await opened; if (!p) return; await p.close(); await journal.update(item.jobId, { finished_at: new Date().toISOString(), stage: null, ...patch }).catch(() => {}); };
    item.done = Promise.resolve().then(() => discover(id, chain)).then(async ({ token, notes }) => {
      const p = await opened;
      p?.done("discover", notes.join("; ").slice(0, 300) || null);
      p?.start("add");
      const taken = new Set([...Object.keys(ctx.tokens()), ...Object.keys(readRegistry(ctx.registryFile).removed)]);
      /* вернувшийся после удаления токен получает прежний ключ */
      const old = Object.entries(readRegistry(ctx.registryFile).removed).find(([, t]) => t.address === token.address);
      const key = old && !Object.hasOwn(ctx.tokens(), old[0]) ? old[0] : freeKey(token.symbol, taken);
      const built = (await ctx.store.cursor(token.address)) != null;
      addToken(ctx.registryFile, ctx.base(), { ...token, key }, () => built, notes);
      if ((token.chain ?? chainOf(token.address)) === "solana" && !built) setHistoryDays(ctx.registryFile, key, DEFAULT_SOLANA_DAYS);
      await ctx.store.syncTokens?.(ctx.tokens());
      pending.delete(id);
      p?.done("add", "key " + key);
      await finish({ status: "done", token_key: key, result: { key } });
      ctx.jobs.start(key, { source: "adder", by }).catch(() => {}); // ошибка расчёта останется в журнале
      return key;
    }).catch(async (e) => {
      item.error = String(e.message || e);
      const p = await opened;
      if (p?.current) p.fail(p.current, item.error.slice(0, 300));
      await finish({ status: "failed", error: item.error });
    });
    return item.done;
  }
  const list = () => [...pending.values()].map(({ address, startedAt, error }) => ({ address, startedAt, error }));
  const dismiss = (address) => { if (pending.get(address)?.error) pending.delete(address); };
  return { start, list, dismiss };
}

/** Порядок «Обновить все»: сначала токен с самой дорогой позицией своих кошельков, потом избранные (в их порядке), потом остальные (как в списке). */
export function refreshOrder(keys, values, favs) {
  const has = new Set(keys), out = [];
  let top = null;
  for (const k of keys) if (values[k] > 0 && (top == null || values[k] > values[top])) top = k;
  if (top != null) out.push(top);
  for (const k of favs) if (has.has(k) && !out.includes(k)) out.push(k);
  for (const k of keys) if (!out.includes(k)) out.push(k);
  return out;
}

/**
 * «Обновить все»: уже посчитанные токены по одному, в порядке refreshOrder. Идёт в фоне, одна очередь за раз.
 * lists(owner) → { addrs, favs } — кошельки и избранное того, кто нажал; расчёты идут через jobs, поэтому видны в журнале.
 */
export function makeRefreshAll({ jobs, tokens, store, lists, log = () => {} }) {
  let st = null;
  const state = () => st && { running: st.running, startedAt: st.startedAt, total: st.order.length, done: st.done, current: st.current, failed: st.failed };
  async function start(owner) {
    if (st?.running) throw new RegistryError("the refresh of all tokens is already running");
    const all = tokens(), keys = [];
    for (const [key, t] of Object.entries(all)) if ((await store.cursor(t.address)) != null) keys.push(key);
    if (!keys.length) throw new RegistryError("no computed tokens to update");
    let addrs = [], favs = [];
    try { ({ addrs, favs } = await lists(owner)); } catch (e) { log(JSON.stringify({ refresh_all_lists_error: String(e.message || e) })); }
    let values = {};
    if (addrs.length) values = Object.fromEntries(Object.entries((await mineSummary(addrs, all, store, { hidden: true })).tokens).map(([k, v]) => [k, v.value ?? 0]));
    const order = refreshOrder(keys, values, favs);
    st = { running: true, startedAt: Date.now(), order, done: 0, current: null, failed: [] };
    const run = st;
    (async () => {
      for (const key of order) {
        run.current = key;
        try { await jobs.start(key, { source: "admin", by: owner }); }
        catch (e) { run.failed.push({ key, error: String(e.message || e).slice(0, 200) }); }
        run.done++;
      }
      run.current = null;
      run.running = false;
    })();
    return state();
  }
  return { start, state };
}

/** Отвечает на /api/admin/*. ctx: gate, isAdmin(req), tokens() — актуальный список, base(), registryFile, store, jobs, adder. */
export async function handleAdmin(req, res, u, ctx, send) {
  if (!u.pathname.startsWith("/api/admin/")) return false;
  const address = ctx.gate.session(req);
  if (!address) return send(res, 401, { error: "sign in with the admin wallet" }), true;
  if (!ctx.isAdmin(req)) return send(res, 403, { error: "wallet " + address + " is not an admin" }), true;
  const action = u.pathname.slice("/api/admin/".length);
  try {
    if (action === "state" && req.method === "GET") return send(res, 200, { address, tokens: await describe(ctx), pending: ctx.adder.list(), refreshAll: ctx.refreshAll?.state() ?? null, held: ctx.held?.state() ?? null }), true;
    /* журнал задач: последние задачи с этапами; одна задача — по id */
    if (action === "jobs" && req.method === "GET") return send(res, 200, { address, now: new Date().toISOString(), jobs: await ctx.jobs.journal.list({ limit: Math.min(200, +u.searchParams.get("limit") || 60) }) }), true;
    if (action === "access" && req.method === "GET") return send(res, 200, { address, ...(await ctx.access?.() ?? {}) }), true;
    if (action === "job" && req.method === "GET") {
      const job = await ctx.jobs.journal.get(u.searchParams.get("id"));
      return send(res, job ? 200 : 404, job ? { now: new Date().toISOString(), job } : { error: "no such job" }), true;
    }
    if (req.method !== "POST") return send(res, 405, { error: "POST required" }), true;
    if (!sameSite(req)) return send(res, 403, { error: "request not from this site" }), true;
    const body = await readBody(req);
    if (action === "add") ctx.adder.start(String(body.address ?? "").trim(), ctx, { by: address, chain: typeof body.chain === "string" && body.chain !== "auto" ? body.chain : null });
    else if (action === "dismiss") ctx.adder.dismiss(body.address);
    else if (action === "refresh-all") await ctx.refreshAll.start(address);
    else if (action === "visible") {
      const t = Object.hasOwn(ctx.tokens(), body.key ?? "") ? ctx.tokens()[body.key] : null;
      if (body.visible === true && t && (await ctx.store.cursor(t.address)) == null) throw new RegistryError("compute the token first: there is no data yet");
      setVisible(ctx.registryFile, ctx.base(), body.key, body.visible);
    } else if (action === "remove") {
      /* идущий расчёт снимается сам: сначала проверяем, что удаление вообще допустимо, чтобы не снять расчёт зря */
      if (ctx.jobs.state(body.key)?.running) {
        if (!Object.hasOwn(ctx.tokens(), body.key ?? "") || body.confirm !== body.key) removeToken(ctx.registryFile, body.key, body.confirm, ctx.base()); // бросит нужную ошибку
        if (!(await ctx.jobs.stop(body.key))) throw new RegistryError("the calculation is still stopping, retry in a minute");
      }
      if (ctx.devJobs?.state(body.key)?.running && Object.hasOwn(ctx.tokens(), body.key ?? "") && body.confirm === body.key) await ctx.devJobs.stop(body.key);
      removeToken(ctx.registryFile, body.key, body.confirm, ctx.base());
    } else if (action === "refresh") {
      if (!Object.hasOwn(ctx.tokens(), body.key ?? "")) throw new RegistryError("no such token");
      ctx.jobs.start(body.key, { by: address }).catch(() => {}); // первый расчёт долгий: ошибка останется в журнале
    } else if (action === "dev-audit") {
      /* анализ создателя запуска: только администратор и только по кнопке; страница токена показывает готовый результат */
      const t = Object.hasOwn(ctx.tokens(), body.key ?? "") ? ctx.tokens()[body.key] : null;
      if (!t) throw new RegistryError("no such token");
      if (!ctx.devJobs) throw new RegistryError("dev analysis is not available on this server");
      if ((await ctx.store.cursor(t.address)) == null) throw new RegistryError("compute the token first: the analysis uses its trades");
      ctx.devJobs.start(body.key, { by: address }).catch(() => {}); // ошибка останется в журнале
    } else if (action === "window") {
      if (ctx.jobs.state(body.key)?.running) throw new RegistryError("this token is being calculated: change the window after it finishes or cancel the job");
      setHistoryDays(ctx.registryFile, body.key, +body.days);
    } else if (action === "cancel") {
      if (!(await ctx.jobs.cancel(body.id))) throw new RegistryError("the job has already finished");
    } else if (action === "retry") {
      const job = await ctx.jobs.journal.get(body.id);
      if (!job) throw new RegistryError("no such job");
      if (["queued", "running"].includes(job.status)) throw new RegistryError("the job is still running");
      if (job.kind === "discover") ctx.adder.start(job.address, ctx, { by: address, resumedFrom: job.id });
      else if (job.kind === "dev") {
        if (!Object.hasOwn(ctx.tokens(), job.token_key ?? "")) throw new RegistryError("the token is no longer in the list");
        ctx.devJobs?.start(job.token_key, { by: address, resumedFrom: job.id }).catch(() => {});
      } else {
        if (!Object.hasOwn(ctx.tokens(), job.token_key ?? "")) throw new RegistryError("the token is no longer in the list");
        ctx.jobs.start(job.token_key, { by: address, resumedFrom: job.id }).catch(() => {});
      }
    } else return send(res, 404, { error: "no such action" }), true;
    await ctx.store.syncTokens?.(ctx.tokens()); // каталог в Postgres следует за списком администратора
    return send(res, 200, { ok: true, tokens: await describe(ctx), pending: ctx.adder.list(), refreshAll: ctx.refreshAll?.state() ?? null, held: ctx.held?.state() ?? null }), true;
  } catch (e) {
    return send(res, e instanceof RegistryError ? 400 : 500, { error: String(e.message || e) }), true;
  }
}

/** Состояние анализа создателя для карточки: идёт ли, чем кончился последний, когда посчитан сохранённый результат. */
async function devState(t, key, devJobs, lastDev, store, built) {
  if (!devJobs) return null;
  const saved = built ? await store.getMeta(t.address, "devAudit") : null;
  return { job: devJobs.state(key), lastJob: lastDev[key] ?? null,
    saved: saved ? { at: saved.at, dev: saved.dev?.wallet ?? null, caution: !!saved.flags?.caution, partial: saved.notes?.length ?? 0 } : null };
}

async function describe({ tokens, store, jobs, devJobs, registryFile }) {
  const { notes } = readRegistry(registryFile);
  const last = await jobs.journal.lastByToken().catch(() => ({}));
  const lastDev = devJobs ? await jobs.journal.lastByToken({ kind: "dev" }).catch(() => ({})) : {};
  const out = [];
  for (const [key, t] of Object.entries(tokens())) {
    const built = (await store.cursor(t.address)) != null;
    const v = built ? await store.getMeta(t.address, "verify") : null; // сверка балансов с цепью есть только у Solana
    const updatedAt = built ? await store.cursorAt(t.address) : null, holders = built ? await store.holders(t.address) : null;
    out.push({ key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", address: t.address, public: t.public, added: t.added, built,
      onCurve: !!t.curve && !t.poolId, updatedAt, holders,
      verify: v ? { matched: v.matched, holders: v.holders } : null, job: jobs.state(key), lastJob: last[key] ?? null, notes: notes[key] ?? [],
      window: built ? await store.getMeta(t.address, "window") : null, historyDays: t.historyDays ?? null,
      dev: await devState(t, key, devJobs, lastDev, store, built),
      settings: t.added ? { decimals: t.decimals, supply: t.supply, poolId: t.poolId, startBlock: t.startBlock, curve: t.curve, curveRange: t.curveRange, quotes: t.quotes, historyDays: t.historyDays } : null });
  }
  return out;
}
