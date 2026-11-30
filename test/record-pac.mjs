// Записывает вход для офлайн-теста p/acc (PACC, Solana): историю транзакций в порядке расчёта, часовые курсы,
// балансы всех владельцев на цепи и итог расчёта текущим кодом (эталон для регрессии).
// Запуск, нужна сеть: node test/record-pac.mjs. Перезапись эталона — осознанное решение: сначала посмотрите, что изменилось.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadConfig } from "../src/service.mjs";
import { loadHistory, makeSolana, repairHistory } from "../src/solana-load.mjs";
import { chainBalances, rateSeries } from "../src/solana-service.mjs";
import { snapshot, computePac } from "./pac-setup.mjs";

const fx = (f) => fileURLToPath(new URL("../fixtures/" + f, import.meta.url));
const t = loadConfig().tokens.pacc;
const h = await loadHistory(t.address, { log: (o) => console.log(JSON.stringify(o)) });
if (h.missing) throw new Error("история загружена не полностью: " + h.missing);
const sol = makeSolana();
const chain = await chainBalances(sol, t.address);
await repairHistory(sol, t.address, h.byId, chain, { log: (o) => console.log(JSON.stringify(o)) });
const rank = new Map(h.order.map((sig, i) => [sig, i]));
const records = [...h.byId.values()]
  .sort((a, b) => a.slot - b.slot || (rank.get(a.sig) ?? Infinity) - (rank.get(b.sig) ?? Infinity))
  .map(({ sig, slot, t: time, signers, tok }) => ({ sig, slot, t: time, signers, tok }));
const series = await rateSeries(t, records[0].t * 1000);
const input = { mint: t.address, records, series, chain: [...chain.entries()].filter(([, v]) => v > 0) };
const out = await computePac(input);
input.expected = { stats: out.stats, venues: [...out.venues], rows: snapshot(out.rows) };
writeFileSync(fx("pac-input.json.gz"), gzipSync(JSON.stringify(input), { level: 9 }));
console.log(JSON.stringify({ records: records.length, holders: input.chain.length, rows: out.rows.length, stats: out.stats, venues: [...out.venues] }));
