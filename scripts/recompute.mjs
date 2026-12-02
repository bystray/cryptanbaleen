// Полный пересчёт токена с самого начала по текущим правилам (src/stream.mjs): когда правило расчёта изменилось,
// а позиции в базе посчитаны по старому. Курс, свечи и позиции строятся заново, прежние значения не подмешиваются.
// По умолчанию только считает и показывает, что изменится; в базу ничего не пишет.
//   node scripts/recompute.mjs <ключ токена>            — расчёт и сравнение с базой
//   node scripts/recompute.mjs <ключ токена> --apply    — то же и запись: позиции, связи, свечи и курсор заменяются одной транзакцией.
//     Защиты (src/recompute-guard.mjs): не пишет, если строк стало меньше, пропали кошельки или у заметной доли кошельков сдвиг заметный (код выхода 3); обойти — --force.
// Подключение к базе — как у сервера (BALEEN_STORE, BALEEN_PG_URL). Токены Solana не пересчитываются: правило касается Swap v4.
// Запускать, когда сервис не дочитывает этот токен (таймер обновления остановлен): блокировка расчёта живёт в процессе сервера.
import { compareRows, refusal } from "../src/recompute-guard.mjs";
import { loadConfig, openDb, refreshToken } from "../src/service.mjs";

const key = process.argv[2], apply = process.argv.includes("--apply"), force = process.argv.includes("--force");
const t = key && loadConfig().tokens[key];
if (!t) { console.error("использование: node scripts/recompute.mjs <ключ токена> [--apply]; токены: " + Object.keys(loadConfig().tokens).join(", ")); process.exit(2); }
if (t.chain === "solana") { console.error("токен Solana: пересчёт не нужен"); process.exit(2); }

const real = openDb();
try {
  const old = new Map((await real.loadPositions(t.address)).map((r) => [r.wallet, r]));
  const oldCursor = await real.cursor(t.address);
  let fresh = null;
  /* для расчёта токен «ещё не считался»: нет курсора и прежних свечей; запись — только по --apply и с заменой всего токена */
  const store = {
    ...real,
    cursor: async (a) => (a === t.address ? null : real.cursor(a)),
    getMeta: async (a, k) => (a === t.address && ["last", "ohlc", "ohlc1m"].includes(k) ? null : real.getMeta(a, k)),
    saveState: async (tok, s) => { fresh = s; }, // запись — после сравнения и защит, ниже
  };
  const res = await refreshToken(key, { store, log: (m) => console.log(m) });
  console.log(JSON.stringify({ token: key, mode: res.mode, blocks: res.blocks, sec: res.sec, rowsOld: old.size, rowsNew: fresh.rows.length, cursorOld: oldCursor, cursorNew: fresh.block }));

  const cmp = compareRows([...old.values()], fresh.rows);
  const { diffs } = cmp;
  console.log(JSON.stringify({ unchanged: cmp.same, changed: diffs.length, material: cmp.material, newWallets: cmp.added, goneWallets: cmp.gone, goneExpected: cmp.goneList.filter((w) => (fresh.meta?.lockers ?? []).includes(w)).length }));
  diffs.sort((a, b) => Math.abs(b.dRealized) - Math.abs(a.dRealized));
  for (const d of diffs.slice(0, 10)) console.log(JSON.stringify(d));
  if (!apply) { console.log("в базу ничего не записано; для записи добавьте --apply"); }
  else {
    const why = refusal(old.size, fresh.rows.length, cmp, fresh.meta?.lockers ?? []);
    if (why && !force) {
      console.log(JSON.stringify({ refused: true, reason: why }));
      process.exitCode = 3;
    } else { await real.saveState(t, { ...fresh, replace: true }); console.log("записано: позиции токена заменены"); }
  }
} finally {
  await real.close();
}
