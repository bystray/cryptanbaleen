// Вкладка Dev на площадке Pons (Robinhood): создатель и получатель комиссий по фабрике, выводы комиссий, ликвидность запуска,
// блокировки и новые признаки. Ответы узла для FEM записаны в test/fixtures/dev-fem-robinhood.json: тесты не ходят в сеть.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launchedToken, claimedFees, launchLiquidity, liquidityView, gentleLogs, PONS } from "../src/dev-audit-evm.mjs";
import { locksOf, flagsOf } from "../src/dev-audit.mjs";

const FIX = JSON.parse(readFileSync(new URL("./fixtures/dev-fem-robinhood.json", import.meta.url), "utf8"));
/** Узел из записи: неизвестный запрос — ошибка, чтобы тест не прошёл молча на другом наборе вызовов. */
const replay = () => ({
  call: async (m, p) => { const k = m + " " + JSON.stringify(p); if (!(k in FIX.calls)) throw new Error("not recorded: " + k.slice(0, 160)); return FIX.calls[k]; },
  blockTime: async (n) => new Date(FIX.times[n]),
});
const FEM = "0x6f6a3a9b30f783ef9f9f8651e49b797b8c2aa117", DEV = "0xd6eca302b5e6b95d3d781e18be5099e6f43acf84";
const MANAGER = "0x8366a39cc670b4001a1121b8f6a443a643e40951", HOOK = "0xe5e702641ea86f4ae6cc3cdaed2b886f976be044";
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test("FEM: создатель, получатель комиссий и фаза по getLaunchedToken фабрики", async () => {
  const lt = await launchedToken(replay(), PONS.robinhood.factory, FEM);
  assert.equal(lt.deployer, DEV);
  assert.equal(lt.feeRecipient, DEV);
  assert.equal(lt.curve, "0x2aef0c3ad996d46dcfd379accdd0553470173f01");
  assert.equal(lt.phase, 2); // ликвидность перенесена в пул
});

test("FEM: выводы комиссий из эскроу совпадают с ручной проверкой (и новый вывод после неё)", async () => {
  const f = await claimedFees(replay(), PONS.robinhood.escrow, DEV, FIX.head, { sleep: async () => {} });
  assert.equal(f.claims.length, 4);
  const byTx = new Map(f.claims.map((x) => [x.tx.slice(0, 10), x.value]));
  near(byTx.get("0x975c7d01"), 1.436621, 1e-6);
  near(byTx.get("0x2620e642"), 3.144543, 1e-6);
  near(byTx.get("0x564c3b63"), 0.888145, 1e-6);
  near(byTx.get("0x975c7d01") + byTx.get("0x2620e642") + byTx.get("0x564c3b63"), 5.4693, 1e-3);
  near(f.total, 5.4842, 1e-3);
  assert.ok(f.claims.every((x) => x.at > Date.parse("2026-11-01")));
});

test("FEM: ликвидность — пул площадки (хук Pons), а не посторонние пулы GeckoTerminal на $4,88", async () => {
  const lt = await launchedToken(replay(), PONS.robinhood.factory, FEM);
  const liq = await launchLiquidity(replay(), { manager: MANAGER, launchHook: HOOK, token: FEM, launch: lt, head: FIX.head, from: 122692141 });
  assert.equal(liq.where, "pool");
  assert.equal(liq.pool, "0xee859438b9511a5f4182244c4bcfa1fbeaa3b78f5546442fc0551146fce5fd7b");
  near(liq.quote, 2.377, 0.01);
  const v = liquidityView(liq, 3000, { fdvUsd: 12147 });
  assert.equal(v.dead, false);
  assert.equal(v.thinLiquidity, false);
});

test("ликвидность меньше 1 % оценки — оценка не настоящая; на кривой — баланс кривой", async () => {
  const v = liquidityView({ where: "pool", quote: 0.001 }, 3000, { fdvUsd: 12147 });
  assert.equal(v.reserveUsd, 3);
  assert.equal(v.dead, true);
  assert.equal(v.thinLiquidity, true);
  const c = { call: async (m) => (m === "eth_getBalance" ? "0xde0b6b3a7640000" : null) };
  const liq = await launchLiquidity(c, { launch: { phase: 0, curve: "0xc" }, token: "0xt", head: 1 });
  assert.deepEqual(liq, { where: "curve", quote: 1 });
  assert.equal(liquidityView(liq, null).reserveUsd, undefined); // без курса — только в монете сети
});

test("бережные события: окно делится пополам при переполнении, отказ узла повторяется", async () => {
  const seen = [];
  let fails = 1;
  const c = { call: async (m, [f]) => {
    const a = parseInt(f.fromBlock, 16), b = parseInt(f.toBlock, 16);
    seen.push([a, b]);
    if (fails-- > 0) throw new Error("HTTP 429");
    if (b - a > 49) throw Object.assign(new Error("logs matched by query exceeds limit of 10000"), { rpc: true });
    return [{ a }];
  } };
  const out = await gentleLogs(c, {}, 0, 199, { span: 100, sleep: async () => {} });
  assert.deepEqual(out.map((x) => x.a), [0, 50, 100, 150]);
  assert.deepEqual(seen[0], seen[1]); // после 429 тот же запрос
});

/* FLETCH (ручная проверка): заблокировано, через полтора месяца выведено и продано через 2 минуты */
const DEVW = "0xdev", LOCK = "0xlock", S = 1_000_000_000;
const row = (wallet, trades) => ({ wallet, trades: JSON.stringify(trades), ntr: trades.length, remaining: 0, balance: 0, peak: 0 });
const T_LOCK = Date.parse("2026-07-26") / 1000, T_BACK = Date.parse("2026-09-07") / 1000;

test("блокировка: заблокировано, взято обратно и продано в течение часа", () => {
  const links = new Map([[DEVW + "|" + LOCK, [54e6, 1, T_LOCK, T_LOCK]], [LOCK + "|" + DEVW, [54e6, 1, T_BACK, T_BACK]]]);
  const rows = [row(DEVW, [[T_LOCK - 100, 1, 60e6, 0.001], [T_BACK + 120, 2, 54.13e6, 0.002]])];
  const k = locksOf({ dev: DEVW, links, rows, contracts: new Set([LOCK]), supply: S });
  assert.equal(k.list.length, 1);
  near(k.lockedPct, 5.4, 1e-9);
  near(k.returnedPct, 5.4, 1e-9);
  near(k.soldAfterUnlockPct, 5.413, 1e-9);
  assert.equal(k.list[0].lagSec, 120);
  const f = flagsOf({ share: { inData: true, soldShare: 0.9, locks: k } });
  assert.ok(f.flags.some((x) => x.level === "warn" && /lock/.test(x.text)));
});

test("блокировка без возврата — пометка, а не предупреждение", () => {
  const links = new Map([[DEVW + "|" + LOCK, [17.2e6, 1, T_LOCK, T_LOCK]]]);
  const k = locksOf({ dev: DEVW, links, rows: [], contracts: new Set([LOCK]), supply: S });
  assert.equal(k.soldAfterUnlockPct, 0);
  const f = flagsOf({ share: { inData: true, soldShare: 0, locks: k } });
  assert.deepEqual(f.flags.map((x) => x.level), ["info"]);
});

test("признаки: серийный создатель, связанные кошельки и доход с комиссий", () => {
  const launches = { list: [{ self: true, wallet: "0xa" }, { wallet: "0xa", dead: true }, { wallet: "0xb", dead: false }] };
  const f = flagsOf({ share: { inData: true, soldShare: 0, burnedPct: 0 }, launches, fees: { total: 5.48, quote: "ETH" } });
  const serial = f.flags.find((x) => x.group === "launches");
  assert.equal(serial.level, "warn");
  assert.match(serial.text, /serial creator: 3 launches from 2 linked wallets/);
  const fees = f.flags.find((x) => x.group === "fees");
  assert.equal(fees.level, "info");
  assert.match(fees.text, /5\.480 ETH .*earns on fees/);
  assert.equal(f.caution, false); // одна группа предупреждений
});

test("без запусков, комиссий и блокировок — признаков нет, как раньше", () => {
  const f = flagsOf({ share: { inData: true, soldShare: 0.1, burnedPct: 0, locks: { list: [], lockedPct: 0, returnedPct: 0, soldAfterUnlockPct: 0 } }, launches: { list: [{ self: true }] }, fees: { total: 0 } });
  assert.deepEqual(f.flags, []);
});
