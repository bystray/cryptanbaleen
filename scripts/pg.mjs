// Переезд на Postgres. Подключение — BALEEN_PG_URL (см. src/pg-store.mjs), SQLite — data/positions.sqlite.
//   node scripts/pg.mjs migrate   — применить новые db/migrations/*.sql
//   node scripts/pg.mjs copy      — migrate, затем расчёт всех токенов SQLite → Postgres (с заменой), каталог токенов,
//                                   настройки доступа (config/gate.json) и администраторы (data/admin.json)
//   node scripts/pg.mjs verify    — построчная сверка SQLite и Postgres; код выхода 1 при расхождении
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/service.mjs";
import { openStore } from "../src/store.mjs";
import { openPgStore } from "../src/pg-store.mjs";
import { copySqliteToPg, compareStores, sqliteTokens } from "../src/pg-copy.mjs";

const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const cmd = process.argv[2];
if (!["migrate", "copy", "verify"].includes(cmd)) { console.error("использование: node scripts/pg.mjs migrate|copy|verify"); process.exit(2); }

const pg = openPgStore();
/* числа читаются точно только при extra_float_digits > 0 (db/setup.sql), иначе сверка видит ложные расхождения */
const [{ efd }] = await pg.sql`select current_setting('extra_float_digits')::int as efd`;
if (efd < 1) { console.error("extra_float_digits = " + efd + ": Postgres округляет double precision. См. db/setup.sql"); await pg.close(); process.exit(1); }
try {
  if (cmd === "migrate" || cmd === "copy") console.log("миграции:", (await pg.migrate()).join(", ") || "новых нет");
  if (cmd === "copy" || cmd === "verify") {
    const lite = openStore(root("data/positions.sqlite"));
    try {
      if (cmd === "copy") {
        const tokens = loadConfig().tokens;
        await pg.syncTokens(tokens);
        const res = await copySqliteToPg(lite, pg, tokens, { log: console.log });
        const adminFile = root("data/admin.json");
        const admins = existsSync(adminFile) ? JSON.parse(readFileSync(adminFile, "utf8")).admins ?? [] : [];
        await pg.importProduct({ gate: JSON.parse(readFileSync(root("config/gate.json"), "utf8")), admins });
        console.log(`скопировано токенов: ${res.copied.length}, пропущено: ${res.skipped.length}; администраторов: ${admins.length}`);
      }
      const res = await compareStores(lite, pg, sqliteTokens(lite));
      for (const t of res.tokens) console.log(t.problems.length ? "РАСХОДИТСЯ" : "совпадает", t.address, "позиций", t.positions, ...(t.problems.length ? ["\n", JSON.stringify(t.problems, null, 1)] : []));
      if (!res.ok) process.exitCode = 1;
    } finally { lite.close(); }
  }
} finally { await pg.close(); }
