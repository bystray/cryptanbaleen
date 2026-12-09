// Перенос посчитанных позиций токена на ставку комиссии хука без чтения цепи (src/fee-migrate.mjs).
//   node scripts/migrate-fee.mjs <ключ токена|all>            — расчёт и сводка, в базу ничего не пишет
//   node scripts/migrate-fee.mjs <ключ токена|all> --apply    — то же и запись одной транзакцией: позиции и feeApplied
// Ставка — явная fee токена или сохранённый замер (meta fee, его кладёт обновление токена). Токен, у которого feeApplied уже равен ставке, пропускается.
// Запускать при остановленном сервисе и таймере обновления: иначе дочитка может записать часть позиций по старой ставке поверх перенесённых.
// Подключение к базе — как у сервера (BALEEN_STORE, BALEEN_PG_URL).
import { readFileSync, existsSync } from "node:fs";
import { loadConfig, openDb, anchorsFile } from "../src/service.mjs";
import { migratePositions, offlineClock } from "../src/fee-migrate.mjs";

const arg = process.argv[2], apply = process.argv.includes("--apply");
const cfg = loadConfig();
const keys = arg === "all" ? Object.keys(cfg.tokens) : [arg];
if (!arg || keys.some((k) => !cfg.tokens[k])) { console.error("использование: node scripts/migrate-fee.mjs <ключ токена|all> [--apply]; токены: " + Object.keys(cfg.tokens).join(", ")); process.exit(2); }

const store = openDb();
const usd = (x) => "$" + Math.round(x).toLocaleString("en-US");
try {
  for (const key of keys) {
    const t = cfg.tokens[key];
    if (t.chain === "solana") continue;
    const cursor = await store.cursor(t.address);
    if (cursor == null) continue;
    const saved = typeof t.fee === "number" ? { rate: t.fee } : await store.getMeta(t.address, "fee");
    const f = saved?.rate ?? 0, used = (await store.getMeta(t.address, "feeApplied")) ?? 0;
    if (!(f > 0) || f === used) { console.log(key.padEnd(9), "пропуск: ставка " + f + ", учтена " + used); continue; }
    if (used !== 0) { console.log(key.padEnd(9), "пропуск: в позициях уже учтена другая ставка (" + used + "): нужен полный пересчёт scripts/recompute.mjs"); continue; }
    let curveEndMs = 0;
    const hasCurve = !!t.curve && Array.isArray(t.curveRange);
    if (hasCurve) {
      const file = anchorsFile(t.chain ?? "robinhood");
      if (!existsSync(file)) { console.log(key.padEnd(9), "пропуск: нет файла якорей времени блоков " + file); continue; }
      curveEndMs = offlineClock(JSON.parse(readFileSync(file, "utf8")))(t.curveRange[1]);
    }
    const old = await store.loadPositions(t.address);
    const { rows, stats } = migratePositions(old, { f, curveEndMs, hasCurve });
    const sum = (a, k) => a.reduce((s, r) => s + (r[k] ?? 0), 0);
    console.log(key.padEnd(9), "ставка " + (f * 100).toFixed(2) + "%", "кошельков", stats.total, "точно", stats.exact, "оценка", stats.estimated,
      "| стоимость " + usd(sum(old, "cost_usd")) + " → " + usd(sum(rows, "cost_usd")), "| реализовано " + usd(sum(old, "realized_usd")) + " → " + usd(sum(rows, "realized_usd")));
    if (!apply) continue;
    const was = await store.cursorAt(t.address), at = was ? new Date(was).toISOString() : new Date().toISOString(); // cursorAt: мс или дата, в базе нужна строка ISO
    await store.saveState(t, { rows, block: cursor, links: new Map(), meta: { feeApplied: f }, at });
    console.log(key.padEnd(9), "записано");
  }
} finally { await store.close(); }
