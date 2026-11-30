// Локальный сервис: страница позиций и API поверх хранилища. Запуск: node server/server.mjs [порт]
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadConfig, openDb, refreshToken, tokenView, walletView, bayView, tradesView, candlesView, candleDealsView } from "../src/service.mjs";
import { makeClient } from "../src/resolver.mjs";
import { position, makeCtx } from "../src/position.mjs";
import { ethUsdCoinbase, makeRate } from "../src/price.mjs";
import { loadGateConfig, gateSecret, serviceKey, makeGate } from "../src/gate.mjs";

const PORT = +(process.argv[2] || process.env.PORT || 8788);
const pub = (p) => fileURLToPath(new URL("./public/" + p, import.meta.url));
const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const store = openDb();
const cfg = loadConfig();
const gate = makeGate(loadGateConfig(root("config/gate.json")), { secret: gateSecret(root("data/gate-secret")), refreshKey: serviceKey(root("data/refresh-header")),
  isPublic: (key) => Object.hasOwn(cfg.tokens, key ?? "") && cfg.tokens[key].public === true });

const json = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

/** Проход назад по одному кошельку: те же правила, но без потока, для сверки и разовых запросов. */
async function walkBack(key, wallet) {
  const t = cfg.tokens[key];
  if (t.chain === "solana") throw new Error("проход назад для Solana не реализован");
  const c = makeClient("robinhood");
  const series = await ethUsdCoinbase(Date.parse("2026-08-01"), Date.now(), root("data/eth-usd.json"));
  const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
  const ctx = makeCtx(c, {
    chain: "robinhood", token: t.address, decimals: t.decimals, minBlock: t.startBlock - 1000, pool: { manager: t.manager, poolId: t.poolId },
    series, cache: new Map(), anchor: head, rate: makeRate(c, series), curve: t.curve ? { address: t.curve } : null,
  });
  const t0 = Date.now();
  const p = await position(ctx, { wallet: wallet.toLowerCase() });
  return { wallet: p.wallet, balance: p.balance, remaining: p.remaining, cost: p.cost_usd, entry: p.entry_usd, entryAt: p.entry_at, realized: p.realized_usd, unpriced: p.unpriced_amount,
    lots: p.lots.map((l) => ({ amt: l.amt, px: l.px, at: l.at, inherited: l.inherited })), sec: +((Date.now() - t0) / 1000).toFixed(1), calls: c.stats.calls, parents: ctx.stats.parents, head };
}

createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  try {
    if (await gate.handle(req, res, u)) return;
    const deny = await gate.check(req, u.pathname, u.searchParams.get("key"));
    if (deny) return json(res, deny.code, deny.body);
    if (u.pathname === "/api/tokens") {
      return json(res, 200, Object.values(cfg.tokens).map((t) => ({ key: t.key, symbol: t.symbol, name: t.name, built: store.cursor(t.address) != null })));
    }
    if (u.pathname === "/api/token") {
      const v = tokenView(u.searchParams.get("key"), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "нет токена" });
    }
    if (u.pathname === "/api/bay") {
      const v = bayView(u.searchParams.get("key"), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "нет токена" });
    }
    if (u.pathname === "/api/candles") {
      const v = candlesView(u.searchParams.get("key"), store);
      return v ? json(res, 200, v) : json(res, 404, { error: "нет токена" });
    }
    /* итоги свечи открыты всегда; кошельки поимённо у закрытого токена — только после входа (config/gate.json) */
    if (u.pathname === "/api/candle" || u.pathname === "/api/candle-wallets") {
      const v = candleDealsView(u.searchParams.get("key"), +u.searchParams.get("from"), +u.searchParams.get("to"), store);
      if (!v) return json(res, 404, { error: "нет токена или неверный интервал" });
      return json(res, 200, u.pathname === "/api/candle" ? { totals: v.totals, partial: v.partial } : { wallets: v.wallets });
    }
    if (u.pathname === "/api/trades") {
      const v = tradesView(u.searchParams.get("key"), u.searchParams.get("addr") || "", store);
      return v ? json(res, 200, v) : json(res, 404, { error: "нет кошелька" });
    }
    if (u.pathname === "/api/wallet") {
      const v = walletView(u.searchParams.get("key"), u.searchParams.get("addr") || "", store);
      return v ? json(res, 200, v) : json(res, 404, { error: "нет кошелька" });
    }
    if (u.pathname === "/api/refresh" && req.method === "POST") {
      return json(res, 200, await refreshToken(u.searchParams.get("key"), { store }));
    }
    if (u.pathname === "/api/walkback") {
      return json(res, 200, await walkBack(u.searchParams.get("key"), u.searchParams.get("addr") || ""));
    }
    const file = u.pathname === "/" ? "index.html" : u.pathname.slice(1);
    if (!/^[\w.\-\/]+$/.test(file) || file.includes("..") || !existsSync(pub(file))) { res.writeHead(404); return res.end("не найдено"); }
    const MIME = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", webp: "image/webp", png: "image/png", svg: "image/svg+xml" };
    res.writeHead(200, { "content-type": MIME[file.split(".").pop()] || "application/octet-stream", "cache-control": "no-cache" });
    res.end(readFileSync(pub(file)));
  } catch (e) {
    json(res, 500, { error: String(e.message || e) });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`http://127.0.0.1:${PORT}`));
