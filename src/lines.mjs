// Чтение большого файла по строкам, по частям: readFileSync одной строкой не берёт больше ~536 МБ
// (предел длины строки в node), а кэш транзакций крупного токена Solana больше.
import { openSync, readSync, closeSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";

/** fn(строка) для каждой непустой строки; chunk — размер части в байтах. */
export function forEachLine(path, fn, chunk = 1 << 22) {
  const fd = openSync(path, "r"), buf = Buffer.alloc(chunk), utf8 = new StringDecoder("utf8");
  let rest = "";
  try {
    for (let n; (n = readSync(fd, buf, 0, chunk, null)) > 0;) {
      const parts = (rest + utf8.write(buf.subarray(0, n))).split("\n");
      rest = parts.pop();
      for (const line of parts) if (line) fn(line);
    }
  } finally { closeSync(fd); }
  rest += utf8.end();
  if (rest) fn(rest);
}
