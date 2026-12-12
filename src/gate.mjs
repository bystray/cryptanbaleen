// Доступ к полному деску по остатку токена в кошельке, как на tetrascore.io: вход подписью сообщения, остаток проверяет сервер.
//
// Поток входа (два запроса, как у них):
//   1. POST /api/gate/nonce {address} — сервер выдаёт текст сообщения (формат SIWE, EIP-4361) и кладёт номер запроса
//      в cookie HttpOnly. Текст запоминает сервер, клиенту он нужен только чтобы показать его в кошельке.
//   2. POST /api/gate/login {address, signature} — сервер восстанавливает адрес из подписи своего же текста,
//      сверяет с заявленным, сжигает nonce и ставит cookie сессии (адрес и срок, подписаны HMAC).
// Остаток читается balanceOf через RPC сети токена и перепроверяется не реже recheckMinutes, пока сессия жива.
// Токен, сеть, порог и закрытые адреса API — в config/gate.json.
// Каждый успешный вход сообщается в onLogin({ wallet, allowed, balance }) — это журнал для статистики подключений (src/login-stats.mjs).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { keccak256, recoverPersonal } from "./evm-sig.mjs";

const NONCE_TTL = 10 * 60_000;
const NONCE_MAX = 5000;
const SESSION = "bln_s", NONCE = "bln_n";

/** Настройки доступа: путь к config/gate.json или уже прочитанный объект (из базы). */
export function loadGateConfig(source) {
  const g = typeof source === "string" ? JSON.parse(readFileSync(source, "utf8")) : structuredClone(source);
  g.token = g.token.toLowerCase();
  g.gated = new Set(g.gated || []);
  g.tokenPaths = new Set(g.tokenPaths || []);
  g.needRaw = BigInt(Math.round(g.threshold * 1e6)) * 10n ** BigInt(g.decimals) / 1000000n;
  return g;
}

/** Секрет для подписи cookie: BALEEN_SECRET из окружения или файл, созданный при первом запуске. */
export function gateSecret(file) {
  if (process.env.BALEEN_SECRET) return process.env.BALEEN_SECRET;
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return readFileSync(file, "utf8").trim();
}

const SERVICE_HEADER = "x-baleen-service";
/** Ключ таймера обновления. Лежит строкой заголовка, чтобы curl читал его из файла (-H @файл) и ключ не был виден в списке процессов. */
export function serviceKey(file) {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${SERVICE_HEADER}: ${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
  }
  const key = readFileSync(file, "utf8").split(":")[1]?.trim();
  if (!key) throw new Error("cannot read the refresh key: " + file);
  return key;
}

/** EIP-55: адрес со смешанным регистром, его ждёт разбор SIWE в кошельках. */
export function checksum(addr) {
  const a = addr.toLowerCase().replace(/^0x/, "");
  const h = keccak256(a).toString("hex");
  return "0x" + [...a].map((c, i) => (parseInt(h[i], 16) >= 8 ? c.toUpperCase() : c)).join("");
}

/** Остаток через eth_call balanceOf, в минимальных единицах. */
export function rpcBalance(rpc, token) {
  return async (wallet) => {
    const data = "0x70a08231" + wallet.toLowerCase().replace(/^0x/, "").padStart(64, "0");
    const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: token, data }, "latest"] }) });
    const j = await r.json();
    if (j.error || !j.result) throw new Error("RPC: " + (j.error?.message || r.status));
    return BigInt(j.result === "0x" ? 0 : j.result);
  };
}

const isAddr = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);
const units = (raw, dec) => Number(raw / 10n ** BigInt(Math.max(dec - 6, 0))) / 10 ** Math.min(dec, 6);
const ruAmount = (n) => n >= 1e6 ? (n / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : n.toLocaleString("en-US", { maximumFractionDigits: n < 1000 ? 3 : 0 });

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function readJson(req, limit = 4096) {
  let body = "";
  for await (const chunk of req) { body += chunk; if (body.length > limit) throw Object.assign(new Error("request too large"), { code: 413 }); }
  try { return JSON.parse(body || "{}"); } catch { throw Object.assign(new Error("JSON expected"), { code: 400 }); }
}

/**
 * Привратник. balanceOf(addr) → BigInt подменяется в тестах; now — часы.
 * handle(req, res, url) отвечает на /api/gate/*; check(req, path) решает, пускать ли на закрытый адрес.
 */
export function makeGate(g, { secret, refreshKey = null, isPublic = () => false, admins = () => new Set(), balanceOf = rpcBalance(g.rpc, g.token), now = () => Date.now(), onLogin = null } = {}) {
  const isTimer = (req, path) => {
    if (!refreshKey || (path !== "/api/refresh" && path !== "/api/refresh-all")) return false;
    const a = Buffer.from(String(req.headers[SERVICE_HEADER] || "")), b = Buffer.from(refreshKey);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const nonces = new Map(); // id → { address, message, exp }
  const balances = new Map(); // адрес → { raw, at }

  const mac = (s) => createHmac("sha256", secret).update(s).digest("base64url");
  const sign = (obj) => { const p = Buffer.from(JSON.stringify(obj)).toString("base64url"); return p + "." + mac(p); };
  function unsign(v) {
    const [p, m] = String(v || "").split(".");
    if (!p || !m) return null;
    const a = Buffer.from(mac(p)), b = Buffer.from(m);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try { return JSON.parse(Buffer.from(p, "base64url").toString()); } catch { return null; }
  }
  const secure = (req) => (req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
  const cookie = (req, name, value, maxAgeSec) =>
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure(req) ? "; Secure" : ""}`;

  function session(req) {
    const s = unsign(cookies(req)[SESSION]);
    return s && isAddr(s.a) && s.exp > now() ? s.a.toLowerCase() : null;
  }

  async function held(addr, { fresh = false } = {}) {
    const c = balances.get(addr);
    if (c && !fresh && now() - c.at < g.recheckMinutes * 60_000) return c.raw;
    try {
      const raw = await balanceOf(addr);
      balances.set(addr, { raw, at: now() });
      return raw;
    } catch (e) {
      if (c) return c.raw; // RPC недоступен: последний известный остаток лучше, чем выкинуть держателя
      throw e;
    }
  }

  async function status(req, addr = session(req), opts) {
    const base = { enabled: !!g.enabled, loginButton: g.loginButton !== false, walletConnect: g.walletConnectProjectId || null, chain: g.chain, chainId: g.chainId, token: g.token, symbol: g.symbol, threshold: g.threshold, buyUrl: g.buyUrl, gated: [...g.gated] };
    if (!addr) return { ...base, address: null, held: null, full: !g.enabled, admin: false };
    const raw = await held(addr, opts);
    return { ...base, address: addr, held: units(raw, g.decimals), full: !g.enabled || raw >= g.needRaw, admin: admins().has(addr) };
  }

  function message(req, address, nonce, issued, exp) {
    const host = g.domain || req.headers["x-forwarded-host"] || req.headers.host || "baleen.fit";
    const origin = (secure(req) ? "https://" : "http://") + host;
    return `${host} wants you to sign in with your Ethereum account:\n${checksum(address)}\n\n`
      + `Baleen sign-in: the signature confirms the wallet is yours. It is not a transaction, it costs nothing and gives no right to move funds.\n\n`
      + `URI: ${origin}\nVersion: 1\nChain ID: ${g.chainId}\nNonce: ${nonce}\nIssued At: ${new Date(issued).toISOString()}\nExpiration Time: ${new Date(exp).toISOString()}`;
  }

  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
    res.end(JSON.stringify(body));
  };

  function isAdmin(req) {
    const a = session(req);
    return !!a && admins().has(a);
  }

  async function handle(req, res, u) {
    const p = u.pathname;
    if (!p.startsWith("/api/gate")) return false;
    try {
      if (p === "/api/gate" && req.method === "GET") return send(res, 200, await status(req)), true;
      if (p === "/api/gate/logout" && req.method === "POST") return send(res, 200, { ok: true }, { "set-cookie": cookie(req, SESSION, "", 0) }), true;
      if (p === "/api/gate/nonce" && req.method === "POST") {
        const { address } = await readJson(req);
        if (!isAddr(address)) return send(res, 400, { ok: false, error: "invalid address" }), true;
        const t = now();
        for (const [k, v] of nonces) if (v.exp < t) nonces.delete(k);
        if (nonces.size >= NONCE_MAX) return send(res, 503, { ok: false, error: "too many sign-ins, try again in a minute" }), true;
        const id = randomBytes(16).toString("hex"), nonce = randomBytes(12).toString("hex");
        const msg = message(req, address.toLowerCase(), nonce, t, t + NONCE_TTL);
        nonces.set(id, { address: address.toLowerCase(), message: msg, exp: t + NONCE_TTL });
        return send(res, 200, { ok: true, message: msg, nonce }, { "set-cookie": cookie(req, NONCE, id, NONCE_TTL / 1000) }), true;
      }
      if (p === "/api/gate/login" && req.method === "POST") {
        const { address, signature } = await readJson(req);
        const id = cookies(req)[NONCE], n = id && nonces.get(id);
        if (id) nonces.delete(id); // одна попытка на nonce
        if (!n || n.exp < now()) return send(res, 400, { ok: false, error: "the sign-in request has expired, start again" }), true;
        if (!isAddr(address) || address.toLowerCase() !== n.address) return send(res, 400, { ok: false, error: "the address does not match the sign-in request" }), true;
        let signer;
        try { signer = recoverPersonal(n.message, signature); } catch (e) { return send(res, 400, { ok: false, error: "cannot read the signature: " + e.message }), true; }
        if (signer !== n.address) return send(res, 401, { ok: false, error: "the signature was made by another wallet" }), true;
        const st = await status(req, n.address, { fresh: true });
        const exp = now() + g.sessionHours * 3_600_000;
        /* журнал входов не должен ломать вход: сбой записи только в лог */
        try { await onLogin?.({ wallet: n.address, allowed: st.full, balance: st.held }); } catch (e) { console.error("sign-in log:", e.message || e); }
        return send(res, 200, { ok: true, ...st }, { "set-cookie": [cookie(req, SESSION, sign({ a: n.address, exp }), g.sessionHours * 3600), cookie(req, NONCE, "", 0)] }), true;
      }
      return send(res, 404, { error: "no such address" }), true;
    } catch (e) {
      return send(res, e.code || 500, { ok: false, error: String(e.message || e) }), true;
    }
  }

  /**
   * null — пускать; иначе {code, body} для отказа. key — токен из запроса: у открытого токена (isPublic)
   * адреса из tokenPaths доступны без входа, остальные закрытые адреса (пересчёт, проход назад) — нет.
   */
  async function check(req, path, key = null) {
    if (!g.enabled || !g.gated.has(path) || isTimer(req, path)) return null;
    if (g.tokenPaths.has(path) && isPublic(key)) return null;
    if (isAdmin(req)) return null;
    const need = `${ruAmount(g.threshold)} ${g.symbol}`;
    const addr = session(req);
    if (!addr) return { code: 401, body: { error: `This is the full desk: sign in with a wallet holding ${need}`, gate: "signin", needed: g.threshold, symbol: g.symbol } };
    let st;
    try { st = await status(req, addr); } catch (e) { return { code: 503, body: { error: "could not check the balance: " + e.message, gate: "rpc" } }; }
    if (st.full) return null;
    return { code: 403, body: { error: `This is the full desk: the wallet holds ${ruAmount(st.held)} ${g.symbol}, ${need} needed`, gate: "balance", held: st.held, needed: g.threshold, symbol: g.symbol } };
  }

  return { handle, check, session, isAdmin, isTimer };
}
