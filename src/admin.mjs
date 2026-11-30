// Администратор: адреса кошельков из файла на сервере (data/admin.json: { "admins": ["0x…"] }). Через сайт этот файл
// не меняется. Вход тот же, что у посетителей: подпись сообщения; порог по остатку токена на администратора не действует.
import { readFileSync, existsSync } from "node:fs";
import { addToken, setVisible, removeToken, readRegistry, RegistryError } from "./registry.mjs";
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
  for await (const chunk of req) { body += chunk; if (body.length > limit) throw new RegistryError("слишком большой запрос"); }
  try { return JSON.parse(body || "{}") ?? {}; } catch { throw new RegistryError("ожидался JSON"); }
}

/** Расчёты токенов: один одновременный на токен, с памятью о последней ошибке. */
export function makeJobs(run) {
  const jobs = new Map();
  const start = (key) => {
    const cur = jobs.get(key);
    if (cur?.promise) return cur.promise;
    const job = { startedAt: Date.now(), okAt: cur?.okAt ?? null, error: null, promise: null };
    jobs.set(key, job);
    job.promise = Promise.resolve().then(() => run(key)).then(
      (res) => { job.okAt = Date.now(); job.promise = null; return res; },
      (e) => { job.error = String(e.message || e); job.promise = null; throw e; });
    return job.promise;
  };
  const state = (key) => { const j = jobs.get(key); return j ? { running: !!j.promise, startedAt: j.startedAt, okAt: j.okAt, error: j.error } : null; };
  return { start, state };
}

const sameAddress = (a, b) => (a.startsWith("0x") ? a.toLowerCase() === b.toLowerCase() : a === b);

/**
 * Добавление по одному адресу: поиск настроек идёт в фоне (бывает несколько минут), найденный токен добавляется
 * скрытым и сразу ставится на расчёт. discover(address) → { token без ключа, notes }.
 */
export function makeAdder(discover) {
  const pending = new Map(); // адрес → { address, startedAt, error }
  function start(address, ctx) {
    chainOf(address);
    if (Object.values(ctx.tokens()).some((t) => sameAddress(t.address, address))) throw new RegistryError("этот адрес уже есть в списке");
    const id = address.startsWith("0x") ? address.toLowerCase() : address;
    const cur = pending.get(id);
    if (cur && !cur.error) return cur.done;
    const item = { address: id, startedAt: Date.now(), error: null, done: null };
    pending.set(id, item);
    item.done = Promise.resolve().then(() => discover(id)).then(async ({ token, notes }) => {
      const taken = new Set([...Object.keys(ctx.tokens()), ...Object.keys(readRegistry(ctx.registryFile).removed)]);
      /* вернувшийся после удаления токен получает прежний ключ */
      const old = Object.entries(readRegistry(ctx.registryFile).removed).find(([, t]) => t.address === token.address);
      const key = old && !Object.hasOwn(ctx.tokens(), old[0]) ? old[0] : freeKey(token.symbol, taken);
      const built = (await ctx.store.cursor(token.address)) != null;
      addToken(ctx.registryFile, ctx.base(), { ...token, key }, () => built, notes);
      await ctx.store.syncTokens?.(ctx.tokens());
      pending.delete(id);
      ctx.jobs.start(key).catch(() => {}); // ошибка расчёта останется в состоянии токена
      return key;
    }).catch((e) => { item.error = String(e.message || e); });
    return item.done;
  }
  const list = () => [...pending.values()].map(({ address, startedAt, error }) => ({ address, startedAt, error }));
  const dismiss = (address) => { if (pending.get(address)?.error) pending.delete(address); };
  return { start, list, dismiss };
}

/** Отвечает на /api/admin/*. ctx: gate, isAdmin(req), tokens() — актуальный список, base(), registryFile, store, jobs, adder. */
export async function handleAdmin(req, res, u, ctx, send) {
  if (!u.pathname.startsWith("/api/admin/")) return false;
  const address = ctx.gate.session(req);
  if (!address) return send(res, 401, { error: "войдите кошельком администратора" }), true;
  if (!ctx.isAdmin(req)) return send(res, 403, { error: "кошелёк " + address + " не администратор" }), true;
  const action = u.pathname.slice("/api/admin/".length);
  try {
    if (action === "state" && req.method === "GET") return send(res, 200, { address, tokens: await describe(ctx), pending: ctx.adder.list() }), true;
    if (req.method !== "POST") return send(res, 405, { error: "нужен POST" }), true;
    if (!sameSite(req)) return send(res, 403, { error: "запрос не с этого сайта" }), true;
    const body = await readBody(req);
    if (action === "add") ctx.adder.start(String(body.address ?? "").trim(), ctx);
    else if (action === "dismiss") ctx.adder.dismiss(body.address);
    else if (action === "visible") {
      const t = Object.hasOwn(ctx.tokens(), body.key ?? "") ? ctx.tokens()[body.key] : null;
      if (body.visible === true && t && (await ctx.store.cursor(t.address)) == null) throw new RegistryError("сначала посчитайте токен: данных ещё нет");
      setVisible(ctx.registryFile, ctx.base(), body.key, body.visible);
    } else if (action === "remove") {
      if (ctx.jobs.state(body.key)?.running) throw new RegistryError("идёт расчёт этого токена, удалите после него");
      removeToken(ctx.registryFile, body.key, body.confirm);
    } else if (action === "refresh") {
      if (!Object.hasOwn(ctx.tokens(), body.key ?? "")) throw new RegistryError("нет такого токена");
      ctx.jobs.start(body.key).catch(() => {}); // первый расчёт долгий: ошибка останется в состоянии
    } else return send(res, 404, { error: "нет такого действия" }), true;
    await ctx.store.syncTokens?.(ctx.tokens()); // каталог в Postgres следует за списком администратора
    return send(res, 200, { ok: true, tokens: await describe(ctx), pending: ctx.adder.list() }), true;
  } catch (e) {
    return send(res, e instanceof RegistryError ? 400 : 500, { error: String(e.message || e) }), true;
  }
}

async function describe({ tokens, store, jobs, registryFile }) {
  const { notes } = readRegistry(registryFile);
  const out = [];
  for (const [key, t] of Object.entries(tokens())) {
    const built = (await store.cursor(t.address)) != null;
    const v = built ? await store.getMeta(t.address, "verify") : null; // сверка балансов с цепью есть только у Solana
    const updatedAt = built ? await store.cursorAt(t.address) : null, holders = built ? await store.holders(t.address) : null;
    out.push({ key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", address: t.address, public: t.public, added: t.added, built,
      onCurve: !!t.curve && !t.poolId, updatedAt, holders,
      verify: v ? { matched: v.matched, holders: v.holders } : null, job: jobs.state(key), notes: notes[key] ?? [],
      settings: t.added ? { decimals: t.decimals, supply: t.supply, poolId: t.poolId, startBlock: t.startBlock, curve: t.curve, curveRange: t.curveRange, quotes: t.quotes } : null });
  }
  return out;
}
