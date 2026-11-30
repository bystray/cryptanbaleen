// Офлайн-расчёт p/acc по записанному входу (fixtures/pac-input.json.gz) тем же путём, что refreshSolana.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { findVenues, runSolana } from "../src/solana-stream.mjs";
import { usdFromSeries } from "../src/solana-service.mjs";
import { exportRows, newState } from "../src/stream.mjs";

export const loadPacInput = () =>
  JSON.parse(gunzipSync(readFileSync(fileURLToPath(new URL("../fixtures/pac-input.json.gz", import.meta.url)))).toString("utf8"));

export async function computePac(input) {
  const { venues } = findVenues(input.records, input.mint, []);
  const st = newState();
  const stats = await runSolana(st, input.records, { mint: input.mint, venues, usdOf: usdFromSeries(input.series) });
  return { venues, stats, st, rows: exportRows(st, { token: input.mint }) };
}

const r6 = (x) => (x == null ? null : +x.toPrecision(12));
/** Главное из строки позиции, в виде, удобном для сравнения и хранения. */
export const snapshot = (rows) =>
  rows.map((r) => [r.wallet, r6(r.balance), r6(r.remaining), r6(r.unpriced_amount), r6(r.entry_usd), r.entry_at ? r.entry_at.getTime() : null, r6(r.realized_usd), r.buys, r.ntr])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
