// Иконки токенов. Картинку берём с GeckoTerminal один раз, кладём в data/icons и дальше отдаём со своего сервера:
// браузеры посетителей на чужой сайт не ходят. Картинку загружает создатель токена, поэтому доверия ей нет:
// только свои домены GeckoTerminal и CoinGecko, без перенаправлений, PNG, JPEG или WebP по содержимому и не больше 1 МБ.
// Чтобы заменить картинку вручную, положите файл data/icons/<адрес токена>.png (или .jpg, .webp).
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { CHAINS } from "./resolver.mjs";
import { join } from "node:path";

const HOSTS = new Set(["coin-images.coingecko.com", "assets.coingecko.com", "assets.geckoterminal.com"]);
const MAX = 1024 * 1024;
const TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const RETRY = 3_600_000;

/** Расширение по первым байтам; null — не картинка допустимого вида (в том числе SVG). */
export function imageKind(b) {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

export function allowedUrl(text) {
  try { const u = new URL(text); return u.protocol === "https:" && !u.port && HOSTS.has(u.hostname); } catch { return false; }
}

async function readLimited(res) {
  const parts = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX) throw new Error("картинка больше 1 МБ");
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

/** Картинка токена с GeckoTerminal; null — у них её нет или она не подходит. Сбой сети — исключение. */
async function download(token, get) {
  const network = token.chain === "solana" ? "solana" : CHAINS[token.chain ?? "robinhood"]?.gecko ?? "robinhood";
  const info = await get(`https://api.geckoterminal.com/api/v2/networks/${network}/tokens/${token.address}`,
    { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (info.status === 404) return null;
  if (!info.ok) throw new Error("GeckoTerminal HTTP " + info.status);
  const url = (await info.json())?.data?.attributes?.image_url;
  if (!allowedUrl(url)) return null;
  const res = await get(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error("картинка: HTTP " + res.status);
  const body = await readLimited(res);
  return imageKind(body) ? body : null;
}

/** icon(token) → { type, body } или null. Неудача запоминается на час, чтобы не спрашивать на каждый показ. */
export function makeIcons(dir, { get = fetch, now = () => Date.now() } = {}) {
  const missed = new Map(), pending = new Map();

  const saved = (name) => {
    for (const [ext, type] of Object.entries(TYPES)) {
      try {
        const body = readFileSync(join(dir, name + "." + ext));
        if (imageKind(body) === ext) return { type, body };
      } catch (e) { if (e.code !== "ENOENT") throw e; }
    }
    return null;
  };

  async function load(token) {
    const name = token.address;
    if (!/^[0-9a-zA-Z]{32,44}$/.test(name)) return null; // адрес становится именем файла
    const have = saved(name);
    if (have) return have;
    if (now() - (missed.get(name) ?? -Infinity) < RETRY) return null;
    try {
      const body = await download(token, get);
      if (body) {
        const ext = imageKind(body), file = join(dir, name + "." + ext);
        mkdirSync(dir, { recursive: true });
        writeFileSync(file + ".tmp", body);
        renameSync(file + ".tmp", file);
        return { type: TYPES[ext], body };
      }
    } catch (e) { console.warn("иконка " + name + ": " + (e.message || e)); }
    missed.set(name, now());
    return null;
  }

  return function icon(token) {
    let job = pending.get(token.address);
    if (!job) {
      job = load(token).finally(() => pending.delete(token.address));
      pending.set(token.address, job);
    }
    return job;
  };
}
