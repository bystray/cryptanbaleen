// Запись и проигрыш ответов JSON-RPC для офлайн-тестов. Ключ ответа: метод и параметры.
// Из логов убираются поля, которые расчёт не читает; у eth_getCode хранится только длина кода (расчёту нужна только она).
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";

const key = (method, params) => method + " " + JSON.stringify(params);
const slim = (method, r) => {
  if (method === "eth_getLogs" && Array.isArray(r)) return r.map(({ blockHash, removed, blockTimestamp, ...l }) => l);
  if (method === "eth_getCode") return { codeLen: r.length };
  return r;
};
const unslim = (method, r) => (method === "eth_getCode" ? "0x" + "0".repeat(r.codeLen - 2) : r);

/** Обёртка над клиентом makeClient: все ответы складываются в память, save(path) пишет их в .json.gz. */
export function recording(c) {
  const book = {};
  return {
    ...c,
    async call(method, params, tries) {
      try {
        const r = await c.call(method, params, tries);
        book[key(method, params)] = { r: slim(method, r) };
        return r;
      } catch (e) {
        if (e.rpc) book[key(method, params)] = { e: e.message };
        throw e;
      }
    },
    save(path) { writeFileSync(path, gzipSync(JSON.stringify(book), { level: 9 })); return Object.keys(book).length; },
  };
}

/** Клиент без сети: отвечает записанным, на незаписанный запрос падает. */
export function replay(path) {
  const book = JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
  const stats = { calls: 0 };
  return {
    stats,
    async call(method, params) {
      stats.calls++;
      const k = key(method, params);
      if (!(k in book)) throw new Error("запрос не записан: " + k.slice(0, 200));
      const x = book[k];
      if (x.e) { const e = new Error(x.e); e.rpc = true; throw e; }
      return unslim(method, x.r);
    },
  };
}
