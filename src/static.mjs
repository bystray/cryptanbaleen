// Отдача файлов страницы с проверкой свежести: браузер хранит копию и спрашивает, не изменилась ли она (ETag → 304 без тела).
// Cache-Control остаётся no-cache: после выкладки (git pull без перезапуска) новая версия видна сразу.
import { createHash } from "node:crypto";

/* слабый: прокси сжимает тот же файл по-разному (zstd, gzip), а содержимое то же */
export const etagOf = (body) => 'W/"' + createHash("sha1").update(body).digest("base64url") + '"';

const bare = (tag) => tag.trim().replace(/^W\//, "");

/** Есть ли etag среди присланных в If-None-Match. */
export const fresh = (header, etag) => !!header && header.split(",").some((t) => bare(t) === bare(etag));

export function sendStatic(req, res, body, type) {
  const etag = etagOf(body), head = { etag, "cache-control": "no-cache" };
  if (fresh(req.headers["if-none-match"], etag)) { res.writeHead(304, head); return res.end(); }
  res.writeHead(200, { "content-type": type, ...head });
  res.end(body);
}
