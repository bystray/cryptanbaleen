// Иконки токенов. Картинку берём с GeckoTerminal, а если там её нет — с DexScreener, один раз, кладём в data/icons и дальше отдаём со своего сервера:
// браузеры посетителей на чужой сайт не ходят. Картинку загружает создатель токена, поэтому доверия ей нет:
// только домены картинок GeckoTerminal, CoinGecko и DexScreener, без перенаправлений, PNG, JPEG или WebP по содержимому и не больше 1 МБ.
// Чтобы заменить картинку вручную, положите файл data/icons/<адрес токена>.png (или .jpg, .webp).
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { CHAINS } from "./resolver.mjs";
import { join } from "node:path";

const HOSTS = new Set(["coin-images.coingecko.com", "assets.coingecko.com", "assets.geckoterminal.com", "cdn.dexscreener.com"]);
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

const ask = (get, url) => get(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });

/** Ссылка на картинку у GeckoTerminal; undefined — токена или картинки у них нет. */
async function geckoUrl(token, network, get) {
  const info = await ask(get, `https://api.geckoterminal.com/api/v2/networks/${network}/tokens/${token.address}`);
  if (info.status === 404) return;
  if (!info.ok) throw new Error("GeckoTerminal HTTP " + info.status);
  return (await info.json())?.data?.attributes?.image_url;
}

/** То же у DexScreener. Он отдаёт пары из всех сетей, а info описывает базовый токен пары: нужны наша сеть и наш адрес. */
async function dexUrl(token, network, get) {
  const res = await ask(get, `https://api.dexscreener.com/latest/dex/tokens/${token.address}`);
  if (!res.ok) throw new Error("DexScreener HTTP " + res.status);
  // в EVM регистр адреса не значим, в Solana значим
  const same = (a) => token.chain === "solana" ? a === token.address : a?.toLowerCase() === token.address.toLowerCase();
  return (await res.json())?.pairs?.find((p) => p.chainId === network && same(p.baseToken?.address) && p.info?.imageUrl)?.info.imageUrl;
}

/** Картинка по ссылке; null — ссылка чужая или это не подходящая картинка. */
async function fetchImage(url, get) {
  if (!allowedUrl(url)) return null;
  const res = await get(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error("картинка: HTTP " + res.status);
  const body = await readLimited(res);
  return imageKind(body) ? body : null;
}

/** Картинка токена; null — ни на одном источнике её нет или она не подходит. Сбой сети — исключение. */
async function download(token, get) {
  const network = token.chain === "solana" ? "solana" : CHAINS[token.chain ?? "robinhood"]?.gecko ?? "robinhood";
  return await fetchImage(await geckoUrl(token, network, get), get)
    ?? await fetchImage(await dexUrl(token, network, get), get);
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
