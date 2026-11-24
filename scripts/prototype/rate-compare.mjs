// Курс ETH/USD, подразумеваемый ценами эталона (price_usd / price_quote), против часовых свечей Coinbase, по каждой сделке.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const series = JSON.parse(readFileSync(fileURLToPath(new URL("../../fixtures/eth-usd-coinbase.json", import.meta.url)))).series;
const lin = (ms) => {
  let lo = 0, hi = series.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (series[m][0] <= ms) lo = m; else hi = m; }
  const [t0, v0] = series[lo], [t1, v1] = series[hi];
  return v0 + ((v1 - v0) * (ms - t0)) / (t1 - t0);
};
const rows = readFileSync(new URL("../../fixtures/ref-implied-rate.csv", import.meta.url), "utf8").trim().split("\n").map((l) => l.split(",").map(Number));
const d = rows.map(([t, r]) => ({ t, d: r / lin(t * 1000) - 1 }));
const a = d.map((x) => Math.abs(x.d)).sort((x, y) => x - y);
const q = (p) => (a[Math.floor(a.length * p)] * 100).toFixed(2) + "%";
console.log({ trades: d.length, p50: q(0.5), p90: q(0.9), p99: q(0.99), max: (a[a.length - 1] * 100).toFixed(1) + "%" });
for (const th of [0.01, 0.02, 0.05, 0.1]) console.log(`|откл| > ${th * 100}%:`, d.filter((x) => Math.abs(x.d) > th).length, "сделок");
// где эталон выше / ниже
console.log("выше курса >2%:", d.filter((x) => x.d > 0.02).length, " ниже курса >2%:", d.filter((x) => x.d < -0.02).length);
