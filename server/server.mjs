// Локальный сервис: страница позиций и API поверх хранилища. Запуск: node server/server.mjs [порт]
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadConfig, openDb, quoteUsd, refreshToken, tokenView, walletView, bayView, bubblesView, bayClustersView, walletsOtherTokensView, tradesView, walletTokensView, bayTradersView, leadersView, candlesView, candleDealsView, wallHistoryView, medianHistoryView, baseTokens, REGISTRY_FILE, solanaBusySec } from "../src/service.mjs";
import { oldRedirect } from "../src/redirects.mjs";
import { sendStatic, IMAGE_CACHE } from "../src/static.mjs";
import { seaView } from "../src/sea.mjs";
import { longsView } from "../src/longs.mjs";
import { heatView } from "../src/heat.mjs";
import { due, modeOf, intervalFor } from "../src/tracking.mjs";
import { readRegistry } from "../src/registry.mjs";
import { adminList, handleAdmin, makeJobs, makeAdder, makeRefreshAll } from "../src/admin.mjs";
import { makeMemoryJournal } from "../src/jobs.mjs";
import { estimateSolana } from "../src/estimate.mjs";
import { makeHeldRefresh } from "../src/held-refresh.mjs";
import { discover } from "../src/discover.mjs";
import { makeIcons } from "../src/icons.mjs";
import { runDevAudit, devView } from "../src/dev-audit-run.mjs";
import { makeClient } from "../src/resolver.mjs";
import { position, makeCtx } from "../src/position.mjs";
import { makeRate, rateAt } from "../src/price.mjs";
import { loadGateConfig, gateSecret, serviceKey, makeGate } from "../src/gate.mjs";
import { makeLoginLog, makeMemoryLoginLog } from "../src/login-stats.mjs";
import { makeWalletBook, makeMemoryBook, handleMyWallets, mineView, mineSummary } from "../src/my-wallets.mjs";
import { makeFavoriteBook, makeMemoryFavoriteBook, handleFavorites } from "../src/favorites.mjs";
import { makeLabelBook, makeMemoryLabelBook, handleLabels, handleLabelCounts, handleAdminWallets } from "../src/wallet-labels.mjs";
import { makeHoldingBook, makeMemoryHoldingBook, handleHoldings } from "../src/onchain.mjs";
import { makeCashReader, handleCash } from "../src/cash.mjs";
import { makeVerdictBook, makeMemoryVerdictBook } from "../src/token-check.mjs";
import { makeTokenJob, makeScheduleBook, makeMemoryScheduleBook, EVERY } from "../src/token-job.mjs";
import { makeMotionBook, handleFigureMotions } from "../src/figure-motions.mjs";
import { handleFigureWeights } from "../src/figure-weights.mjs";

const PORT = +(process.argv[2] || process.env.PORT || 8788);
const pub = (p) => fileURLToPath(new URL("./public/" + p, import.meta.url));
const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const store = openDb();
/* список читается заново на каждый запрос: администратор меняет его на ходу */
const tokens = () => loadConfig().tokens;
/* рабочие токены: без срезов с запуска — те не обновляются и не смешиваются со сводками */
const working = () => Object.fromEntries(Object.entries(tokens()).filter(([, t]) => !t.launchDays));
const findToken = (key) => { const all = tokens(); return Object.hasOwn(all, key ?? "") ? all[key] : null; };
const icons = makeIcons(root("data/icons"));
/* журнал задач в Postgres (без него — в памяти): ход расчёта виден на /admin/jobs и переживает перезапуск */
const journal = store.jobs ?? makeMemoryJournal();
const logJob = (s) => console.log(s);
const jobs = makeJobs((key, { progress }) => refreshToken(key, { store, progress }), {
  journal, log: logJob,
  kindOf: async (key) => { const t = findToken(key); return t && (await store.cursor(t.address)) != null ? "refresh" : "build"; },
  addressOf: (key) => findToken(key)?.address ?? null,
});
/* анализ создателя запуска (вкладка Dev): отдельный исполнитель, запускает только администратор */
const devJobs = makeJobs((key, { progress }) => runDevAudit(key, { store, progress, log: logJob }), {
  journal, log: logJob, kindOf: async () => "dev", addressOf: (key) => findToken(key)?.address ?? null,
});
const adder = makeAdder((address, chain) => discover(address, { nets: loadConfig().nets, chain }), { journal, log: logJob, estimate: estimateSolana });
/* при чтении из Postgres настройки доступа берутся из базы (settings.gate и порог тарифа holder), иначе из config/gate.json */
const gateRaw = (await store.gateConfig?.()) ?? root("config/gate.json");
/* журнал входов: в Postgres, без него — в памяти; сводка в разделе «Доступ» */
const loginLog = (store.sql ?? store.pg?.sql) ? makeLoginLog(store.sql ?? store.pg?.sql) : makeMemoryLoginLog();
const gate = makeGate(loadGateConfig(gateRaw), { onLogin: (e) => loginLog.record(e), secret: gateSecret(root("data/gate-secret")), refreshKey: serviceKey(root("data/refresh-header")),
  isPublic: (key) => findToken(key)?.public === true, admins: adminList(root("data/admin.json")) });
/* расчёты прежнего процесса — прерванные; первые расчёты и поиск настроек продолжаются с места остановки */
const admins = adminList(root("data/admin.json"));
/* раздел «Доступ»: настройки входа по токену, тарифы и администраторы — только для чтения */
async function access() {
  const g = typeof gateRaw === "string" ? JSON.parse(readFileSync(gateRaw, "utf8")) : gateRaw;
  const sql = store.sql ?? store.pg?.sql;
  const tiers = sql ? await sql`select id, title, min_balance, token_slots from baleen.tiers order by position` : null;
  const users = sql ? (await sql`select count(*)::int as n from baleen.users`)[0].n : null;
  return { gate: g, tiers, users, logins: await loginLog.stats(), admins: [...admins()], source: typeof gateRaw === "string" ? "config/gate.json" : "database (settings.gate)" };
}
/* «Мои кошельки» вошедшего: в Postgres, без него — в памяти процесса */
const pgSql = store.sql ?? store.pg?.sql;
const walletBook = pgSql ? makeWalletBook(pgSql) : makeMemoryBook();
const favoriteBook = pgSql ? makeFavoriteBook(pgSql) : makeMemoryFavoriteBook();
const labelBook = pgSql ? makeLabelBook(pgSql) : makeMemoryLabelBook();
const holdingBook = pgSql ? makeHoldingBook(pgSql) : makeMemoryHoldingBook();
const verdictBook = pgSql ? makeVerdictBook(pgSql) : makeMemoryVerdictBook();
const scheduleBook = pgSql ? makeScheduleBook(pgSql) : makeMemoryScheduleBook();
const tokenJob = makeTokenJob({ labels: labelBook, holdings: holdingBook, verdicts: verdictBook, schedule: scheduleBook, tokens, key: process.env.ALCHEMY_API_KEY || "",
  own: async () => (await Promise.all([...admins()].map((a) => walletBook.list(a)))).flat() });
const refreshAll = makeRefreshAll({ jobs, tokens, store, log: (l) => console.log(l),
  lists: async (owner) => ({ addrs: (await walletBook.list(owner)).map((w) => w.wallet), favs: await favoriteBook.list(owner) }) });
/* частый цикл для токенов с позицией администратора (BALEEN_HELD_REFRESH_SEC, 0 — выключен); остальных дочитывает таймер раз в 10 минут */
const heldSec = process.env.BALEEN_HELD_REFRESH_SEC == null ? 60 : +process.env.BALEEN_HELD_REFRESH_SEC;
const trackingCondition = () => readRegistry(REGISTRY_FILE).condition;
/* дочитка по таймеру не встаёт в очередь за долгим расчётом Solana: за ней стояли бы и токены других сетей */
const solanaTaken = (t) => t?.chain === "solana" && solanaBusySec() > 30;
const held = makeHeldRefresh({ jobs, tokens: working, store, owners: () => [...admins()], lists: (owner) => walletBook.list(owner),
  busy: () => !!refreshAll.state()?.running, /* в частом цикле остаются только токены без замедляющего интервала */
  skip: async (key) => { const t = findToken(key); return solanaTaken(t) || modeOf(t, gate.token) === "stopped" || (await intervalFor(store, t, { condition: trackingCondition(), gateToken: gate.token })).ms > 0; }, everyMs: Math.max(10, heldSec) * 1000, log: (l) => console.log(l) });
const adminCtx = { gateToken: gate.token, gate, isAdmin: gate.isAdmin, tokens, base: baseTokens, registryFile: REGISTRY_FILE, store, jobs, devJobs, adder, access, refreshAll, held, estimate: estimateSolana };
jobs.recover({ exists: (key) => !!findToken(key),
  resumeDev: (j) => devJobs.start(j.token_key, { source: "resume", resumedFrom: j.id, attempt: j.attempt + 1 }).catch(() => {}),
  resumeDiscover: (j) => { try { adder.start(j.address, adminCtx, { source: "resume", resumedFrom: j.id, attempt: j.attempt + 1 }); } catch { /* уже в списке */ } } })
  .then((r) => r.interrupted && console.log(JSON.stringify({ recovered: r })))
  .catch((e) => console.error(JSON.stringify({ recover_error: String(e.message || e) })));
/* страницы администратора: короткие адреса вместо имён файлов */
const ADMIN_PAGES = { "/admin": "admin.html", "/admin/": "admin.html", "/admin/jobs": "admin-jobs.html", "/admin/access": "admin-access.html", "/admin/wallets": "admin-wallets.html", "/admin/history": "admin-history.html", "/admin/tracking": "admin-tracking.html", "/admin/figures": "admin-figures.html", "/admin/figures/": "admin-figures.html", "/admin/figures/guardian": "admin-guardian.html", "/admin/figures/guardian/": "admin-guardian.html", "/me": "me.html" };
/* адреса, отдающие или меняющие данные одного токена из ?key= */
const TOKEN_API = new Set(["/api/icon", "/api/token", "/api/bay", "/api/bay-traders", "/api/candles", "/api/medians", "/api/candle", "/api/candle-wallets", "/api/trades", "/api/wallet-tokens", "/api/wallet", "/api/mine", "/api/refresh", "/api/walkback", "/api/bubbles", "/api/bay-clusters", "/api/wallets-tokens", "/api/dev"]);

const json = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

/** Проход назад по одному кошельку: те же правила, но без потока, для сверки и разовых запросов. */
async function walkBack(key, wallet) {
  const t = findToken(key);
  if (t.chain === "solana") throw new Error("walk back is not implemented for Solana");
  if (!t.poolId) throw new Error("walk back is not implemented for a token on the curve");
  const chain = t.chain ?? "robinhood", c = makeClient(chain);
  const series = await quoteUsd(chain, t);
  const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
  const ctx = makeCtx(c, {
    chain, token: t.address, decimals: t.decimals, minBlock: t.startBlock - 1000, pool: { manager: t.manager, poolId: t.poolId },
    series, cache: new Map(), anchor: head, rate: chain === "robinhood" ? makeRate(c, series) : async (_block, ms) => rateAt(series, ms), // пул курса в цепи есть только у Robinhood curve: t.curve ? { address: t.curve } : null,
  });
  const t0 = Date.now();
  const p = await position(ctx, { wallet: wallet.toLowerCase() });
  return { wallet: p.wallet, balance: p.balance, remaining: p.remaining, cost: p.cost_usd, entry: p.entry_usd, entryAt: p.entry_at, realized: p.realized_usd, unpriced: p.unpriced_amount,
    lots: p.lots.map((l) => ({ amt: l.amt, px: l.px, at: l.at, inherited: l.inherited })), sec: +((Date.now() - t0) / 1000).toFixed(1), calls: c.stats.calls, parents: ctx.stats.parents, head };
}

const seaCache = {};
const cashReader = makeCashReader();
/* движения фигур: черновик и опубликованные версии в data/figure-motions.json; правит администратор, опубликованное читают все */
const motionBook = makeMotionBook(root("data/figure-motions.json"));
/* монитор лонгов читает позиции всех токенов, поэтому ответ держится минуту; кэш свой для администратора и для всех и для каждого набора своих кошельков */
/* карта китов считается секунды: готовый ответ отдаётся сразу, а устаревший пересчитывается в фоне, чтобы никто не ждал расчёта */
const heatCache = {}, HEAT_TTL_MS = 60_000;
const heatBuild = (slot) => {
  const hit = heatCache[slot];
  if (hit?.pending) return hit.pending;
  const pending = heatView(store, working(), { hidden: slot === "admin", condition: trackingCondition() })
    .then((data) => { heatCache[slot] = { at: Date.now(), data }; return data; })
    .catch((e) => { const c = heatCache[slot]; if (c?.pending === pending) heatCache[slot] = c.data ? { ...c, pending: null } : undefined; throw e; });
  heatCache[slot] = { ...(hit ?? { at: 0, data: null }), pending };
  return pending;
};
const longsCache = new Map(), LONGS_TTL_MS = 60_000, LONGS_CACHE_MAX = 50;

createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  try {
    if (await gate.handle(req, res, u)) return;
    if (await handleAdminWallets(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, book: labelBook, tokens, store }, json)) return;
    if (await handleFigureMotions(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, book: motionBook }, json)) return;
    if (await handleFigureWeights(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, dir: pub("assets/img/bay") }, json)) return;
    if (await handleHoldings(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, labels: labelBook, holdings: holdingBook, verdicts: verdictBook, schedule: scheduleBook, job: tokenJob, every: EVERY, tokens, key: process.env.ALCHEMY_API_KEY || "", own: (a) => walletBook.list(a) }, json)) return;
    if (await handleCash(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, reader: cashReader }, json)) return;
    /* история стены китов: только администратору, до общего разбора /api/admin/* */
    if (u.pathname === "/api/admin/history" && req.method === "GET") {
      if (!gate.isAdmin(req)) return json(res, 403, { error: "admin only" });
      const v = await wallHistoryView(u.searchParams.get("key"), store, { tokens: tokens() });
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (await handleAdmin(req, res, u, adminCtx, json)) return;
    if (await handleMyWallets(req, res, u, { session: gate.session, book: walletBook }, json)) return;
    if (await handleFavorites(req, res, u, { session: gate.session, book: favoriteBook }, json)) return;
    if (await handleLabels(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, book: labelBook, tokens }, json)) return;
    if (await handleLabelCounts(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, book: labelBook, tokens, store }, json)) return;
    const deny = await gate.check(req, u.pathname, u.searchParams.get("key"));
    if (deny) return json(res, deny.code, deny.body);
    /* скрытый токен для всех, кроме администратора и таймера, не существует */
    if (TOKEN_API.has(u.pathname)) {
      const t = findToken(u.searchParams.get("key"));
      if (!t || (!t.public && !gate.isAdmin(req) && !gate.isTimer(req, u.pathname))) return json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/tokens") {
      const admin = gate.isAdmin(req);
      const list = [];
      for (const t of Object.values(tokens())) if (t.public || admin)
        list.push({ key: t.key, symbol: t.symbol + (t.launchDays ? ` (slice ${t.launchDays}d)` : t.public ? "" : " (hidden)"), slice: t.launchDays ?? null, name: t.name, chain: t.chain ?? "robinhood", address: t.address, built: (await store.cursor(t.address)) != null });
      return json(res, 200, list);
    }
    if (u.pathname === "/api/sea") {
      /* сводка для морской карты; у скрытых токенов для остальных нет даже имени, поэтому кэш свой для администратора и для всех */
      const admin = gate.isAdmin(req), slot = admin ? "admin" : "public", hit = seaCache[slot];
      if (!hit || Date.now() - hit.at > 30_000) seaCache[slot] = { at: Date.now(), list: await seaView(store, working(), { hidden: admin }) };
      return json(res, 200, seaCache[slot].list);
    }
    /* тепловая карта китов (главная): кэш на минуту, свой для администратора и для всех */
    if (u.pathname === "/api/heat") {
      const slot = gate.isAdmin(req) ? "admin" : "public", hit = heatCache[slot];
      if (hit?.data) {
        if (Date.now() - hit.at > HEAT_TTL_MS && !hit.pending) heatBuild(slot).catch((e) => console.error("карта китов:", e.message));
        return json(res, 200, hit.data);
      }
      return json(res, 200, await heatBuild(slot));
    }
    /* монитор лонгов: киты и их вход по токенам, цена, позиция своих кошельков (?addrs=, через запятую) */
    if (u.pathname === "/api/longs") {
      const admin = gate.isAdmin(req), addrs = (u.searchParams.get("addrs") || "").split(",").filter(Boolean).slice(0, 20), slot = (admin ? "admin:" : "public:") + addrs.join(",");
      const now = Date.now(), hit = longsCache.get(slot);
      if (!hit || now - hit.at > LONGS_TTL_MS) {
        for (const [k, v] of longsCache) if (now - v.at > LONGS_TTL_MS) longsCache.delete(k);
        if (longsCache.size >= LONGS_CACHE_MAX) longsCache.delete(longsCache.keys().next().value);
        longsCache.set(slot, { at: now, list: await longsView(store, working(), { hidden: admin, addrs, now, condition: trackingCondition() }) });
      }
      const got = longsCache.get(slot);
      return json(res, 200, { at: got.at, tokens: got.list });
    }
    if (u.pathname === "/api/icon") {
      const icon = await icons(findToken(u.searchParams.get("key")));
      if (!icon) return json(res, 404, { error: "no icon" });
      res.writeHead(200, { "content-type": icon.type, "x-content-type-options": "nosniff", "cache-control": "private, max-age=86400" });
      return res.end(icon.body);
    }
    if (u.pathname === "/api/token") {
      const v = await tokenView(u.searchParams.get("key"), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/bay") {
      /* at — Залив на прошлый момент: только администратору, расчёт проигрывает всю историю */
      const at = Number(u.searchParams.get("at")) || null;
      if (at != null && !gate.isAdmin(req)) return json(res, 403, { error: "admin only" });
      const v = await bayView(u.searchParams.get("key"), store, (u.searchParams.get("addrs") || "").split(",").filter(Boolean), { at });
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/bay-clusters") {
      const v = await bayClustersView(u.searchParams.get("key"), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/bubbles") {
      const v = await bubblesView(u.searchParams.get("key"), store, (u.searchParams.get("addrs") || "").split(",").filter(Boolean));
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    /* вкладка Dev: готовый результат анализа создателя; сам анализ запускает администратор */
    if (u.pathname === "/api/dev") {
      const v = await devView(u.searchParams.get("key"), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/candles") {
      const v = await candlesView(u.searchParams.get("key"), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/medians") {
      const v = await medianHistoryView(u.searchParams.get("key"), store, { tokens: tokens() });
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    /* итоги свечи открыты всегда; кошельки поимённо у закрытого токена — только после входа (config/gate.json) */
    if (u.pathname === "/api/candle" || u.pathname === "/api/candle-wallets") {
      const v = await candleDealsView(u.searchParams.get("key"), +u.searchParams.get("from"), +u.searchParams.get("to"), store);
      if (!v) return json(res, 404, { error: "no token or invalid interval" });
      return json(res, 200, u.pathname === "/api/candle" ? { totals: v.totals, partial: v.partial, groups: v.groups } : { wallets: v.wallets });
    }
    if (u.pathname === "/api/trades") {
      const v = await tradesView(u.searchParams.get("key"), u.searchParams.get("addr") || "", store);
      return v ? json(res, 200, v) : json(res, 404, { error: "no wallet" });
    }
    if (u.pathname === "/api/bay-traders") {
      const v = await bayTradersView(u.searchParams.get("key"), store, { hidden: gate.isAdmin(req) });
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/wallet-tokens") {
      const v = await walletTokensView(u.searchParams.get("key"), u.searchParams.get("addr") || "", store, { hidden: gate.isAdmin(req) });
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/wallets-tokens") {
      const v = await walletsOtherTokensView(u.searchParams.get("key"), (u.searchParams.get("addrs") || "").split(",").filter(Boolean), store, { hidden: gate.isAdmin(req) });
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/wallet") {
      const v = await walletView(u.searchParams.get("key"), u.searchParams.get("addr") || "", store);
      return v ? json(res, 200, v) : json(res, 404, { error: "no wallet" });
    }
    /* прибыльные кошельки: топ по токену и общий список по сети; скрытые токены только администратору */
    if (u.pathname === "/api/leaders") return json(res, 200, await leadersView(store, { hidden: gate.isAdmin(req) }));
    /* позиция своих кошельков по всем токенам: по ней страницы расставляют кнопки токенов */
    if (u.pathname === "/api/mine-all") {
      return json(res, 200, await mineSummary((u.searchParams.get("addrs") || "").split(",").filter(Boolean), working(), store, { hidden: gate.isAdmin(req) }));
    }
    /* свои кошельки в токене: адреса из списка пользователя, через запятую */
    if (u.pathname === "/api/mine") {
      const v = await mineView(u.searchParams.get("key"), (u.searchParams.get("addrs") || "").split(",").filter(Boolean), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "no token" });
    }
    if (u.pathname === "/api/refresh" && req.method === "POST") {
      return json(res, 200, await jobs.start(u.searchParams.get("key"), { source: gate.isTimer(req, u.pathname) ? "timer" : "admin" }));
    }
    /* для таймера: все уже посчитанные токены по очереди; первый расчёт запускает администратор */
    if (u.pathname === "/api/refresh-all" && req.method === "POST") {
      const results = {};
      const once = async (t) => {
        try { const r = await jobs.start(t.key, { source: "timer" }); results[t.key] = { mode: r.mode, sec: r.sec }; return true; }
        catch (e) { results[t.key] = { error: String(e.message || e) }; return false; }
      };
      let failed = [];
      for (const t of Object.values(working())) {
        if ((await store.cursor(t.address)) == null || solanaTaken(t)) continue;
        /* остановленные не обновляются, остальные — по интервалу из Tracking */
        const { ms } = await intervalFor(store, t, { condition: trackingCondition(), gateToken: gate.token });
        if (!due(ms, modeOf(t, gate.token), await store.cursorAt(t.address))) continue;
        if (!(await once(t))) failed.push(t);
      }
      /* узел ответил «слишком часто» (429): отказавшие токены повторяются в конце, пока остальные уже посчитаны, до двух раз с паузой */
      for (let round = 0; round < 2; round++) {
        const again = failed.filter((t) => /429/.test(results[t.key]?.error ?? ""));
        if (!again.length) break;
        await new Promise((done) => setTimeout(done, 30_000));
        failed = failed.filter((t) => !again.includes(t));
        for (const t of again) if (!(await once(t))) failed.push(t);
      }
      return json(res, failed.length ? 500 : 200, results);
    }
    if (u.pathname === "/api/walkback") {
      return json(res, 200, await walkBack(u.searchParams.get("key"), u.searchParams.get("addr") || ""));
    }
    if (process.env.BALEEN_REDIRECT_OLD === "1") { const to = oldRedirect(u.pathname, u.search); if (to) { res.writeHead(301, { location: to }); return res.end(); } }
    /* новые страницы: /sea — карта, /bay/<токен> — Залив, /bay/<токен>/positions — позиции, /bay/<токен>/bubbles — пузыри, /me — мои кошельки, всё в новом дизайне (старая «Мои кошельки» осталась на /me.html) */
    const posRoute = /^\/bay\/[\w-]+\/positions\/?$/.test(u.pathname), bayRoute = /^\/bay\/[\w-]+\/?$/.test(u.pathname), bubRoute = /^\/bay\/[\w-]+\/bubbles\/?$/.test(u.pathname), devRoute = /^\/bay\/[\w-]+\/dev\/?$/.test(u.pathname);
    const file = u.pathname === "/" ? "index.html" : posRoute ? "sea-positions.html" : bubRoute ? "sea-bubbles.html" : devRoute ? "sea-dev.html" : bayRoute ? "sea-bay.html" : u.pathname === "/sea" ? "sea-heat.html" : u.pathname === "/sea-classic" ? "sea.html" : u.pathname === "/longs" ? "sea-longs.html" : u.pathname === "/api-key" ? "api-key.html" : u.pathname === "/guide" ? "guide.html" : u.pathname === "/figures" ? "figures.html" : (u.pathname === "/me" ? "sea-me.html" : ADMIN_PAGES[u.pathname]) ?? u.pathname.slice(1);
    if (!/^[\w.\-\/]+$/.test(file) || file.includes("..") || !existsSync(pub(file))) { res.writeHead(404); return res.end("not found"); }
    const MIME = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", webp: "image/webp", md: "text/plain; charset=utf-8", txt: "text/plain; charset=utf-8", png: "image/png", svg: "image/svg+xml", ico: "image/x-icon", webmanifest: "application/manifest+json" };
    sendStatic(req, res, readFileSync(pub(file)), MIME[file.split(".").pop()] || "application/octet-stream", /^(assets\/img|icons)\//.test(file) ? IMAGE_CACHE : undefined);
  } catch (e) {
    json(res, 500, { error: String(e.message || e) });
  }
}).listen(PORT, "127.0.0.1", () => { console.log(`http://127.0.0.1:${PORT}`); heatBuild("public").catch((e) => console.error("карта китов:", e.message)); if (heldSec > 0) held.start(); setInterval(() => tokenJob.tick().catch((e) => console.error("расписание Tokens:", e.message)), 60_000).unref(); });
