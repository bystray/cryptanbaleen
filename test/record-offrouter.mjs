// Записывает ответы публичного RPC Robinhood для полного потокового расчёта OffRouter до блока эталона
// (fixtures/ref-all-50.csv и ref-balances-50.csv сняты с wallet_lifo_compute на блоке 121 488 572).
// Запуск один раз, нужна сеть: node test/record-offrouter.mjs
import { fileURLToPath } from "node:url";
import { makeClient } from "../src/resolver.mjs";
import { blockClock, linearRate, runStream, newState, exportRows } from "../src/stream.mjs";
import { OFFROUTER, fixtureRate } from "./offrouter-setup.mjs";
import { recording } from "./replay.mjs";

const fx = (f) => fileURLToPath(new URL("../fixtures/" + f, import.meta.url));
const c = recording(makeClient("robinhood"));
const clock = await blockClock(c, { from: OFFROUTER.START - 100_000, to: OFFROUTER.HEAD, step: 50_000, cachePath: fx("block-anchors-robinhood.json") });
const st = newState();
const stats = await runStream(c, OFFROUTER.cfg, st, { from: OFFROUTER.START, to: OFFROUTER.HEAD, rate: fixtureRate(), clock });
// окна для теста инкремента: расчёт до HEAD − 3 млн блоков, затем дочитывание до HEAD
const part = newState();
await runStream(c, OFFROUTER.cfg, part, { from: OFFROUTER.START, to: OFFROUTER.HEAD - 3_000_000, rate: fixtureRate(), clock });
await runStream(c, OFFROUTER.cfg, part, { from: OFFROUTER.HEAD - 3_000_000 + 1, to: OFFROUTER.HEAD, rate: fixtureRate(), clock });
const n = c.save(fx("offrouter-rpc.json.gz"));
console.log(JSON.stringify({ ...stats, rows: exportRows(st, OFFROUTER.cfg).length, recorded: n }));
