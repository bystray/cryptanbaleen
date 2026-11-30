// Удаляет из data/positions.sqlite все токены, которых нет в config/tokens.json (позиции, связи, метаданные, курсор).
// Сначала пишет резервную копию рядом с базой: data/positions.backup-<дата>.sqlite.
// Без --apply только показывает, что удалится.
//   node scripts/prune-tokens.mjs           — показать
//   node scripts/prune-tokens.mjs --apply   — копия, удаление одной транзакцией, сжатие файла
import { existsSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/service.mjs";

const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const dbPath = root("data/positions.sqlite");
if (!existsSync(dbPath)) throw new Error("нет базы " + dbPath);
const keep = Object.values(loadConfig().tokens).map((t) => t.address);
const apply = process.argv.includes("--apply");
const TABLES = ["position", "link", "meta", "token_cursor"];

const db = new DatabaseSync(dbPath);
const ph = keep.map(() => "?").join(",");
const drop = new Map();
for (const t of TABLES)
  for (const { token, n } of db.prepare(`select token, count(*) n from ${t} where token not in (${ph}) group by token`).all(...keep))
    drop.set(token, { ...drop.get(token), [t]: n });
console.log(JSON.stringify({ keep, drop: Object.fromEntries(drop) }, null, 1));
if (!drop.size) { console.log("удалять нечего"); process.exit(0); }
if (!apply) { console.log("ничего не удалено; для удаления: node scripts/prune-tokens.mjs --apply"); process.exit(0); }

const backup = root(`data/positions.backup-${new Date().toISOString().slice(0, 10)}.sqlite`);
if (existsSync(backup)) console.log("копия уже есть, не перезаписываю:", backup);
else { db.exec(`vacuum into '${backup.replace(/'/g, "''")}'`); console.log("копия", backup, statSync(backup).size, "байт"); }

const before = statSync(dbPath).size;
db.exec("begin");
try {
  for (const t of TABLES) console.log("удалено", t, db.prepare(`delete from ${t} where token not in (${ph})`).run(...keep).changes);
  db.exec("commit");
} catch (e) { db.exec("rollback"); throw e; }
db.exec("vacuum");
db.close();
console.log("размер базы", before, "→", statSync(dbPath).size, "байт");
