// Роли запуска: Dev по транзакции создания, Early по первой минуте торгов. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { findDev, devKnown, earlyOf, launchRoles } from "../src/launch.mjs";
import { buildBubbles } from "../src/bubbles.mjs";

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", ZERO = "0x" + "0".repeat(64);
const topic = (a) => "0x" + "0".repeat(24) + a.slice(2);
const TOKEN = "0x" + "11".repeat(20), DEV = "0x" + "d3".repeat(20), POOL = "0x" + "99".repeat(20);
const t = { address: TOKEN, startBlock: 100, supply: 1000, decimals: 18 };
const amt = (n) => "0x" + (BigInt(n) * 10n ** 18n).toString(16);

test("Dev: отправитель транзакции выпуска и его доля в той же транзакции", async () => {
  const calls = [];
  const c = { async call(m, p) {
    calls.push(m);
    if (m === "eth_getLogs") return [{ transactionHash: "0xbb", blockNumber: "0x66" }, { transactionHash: "0xaa", blockNumber: "0x64" }]; // берётся самый ранний
    if (m === "eth_getTransactionByHash") return { hash: "0xaa", from: DEV.toUpperCase().replace("0X", "0x") };
    return { logs: [
      { address: TOKEN, topics: [TRANSFER, ZERO, topic(POOL)], data: amt(970) },
      { address: TOKEN, topics: [TRANSFER, topic(POOL), topic(DEV)], data: amt(20) },
      { address: "0x" + "22".repeat(20), topics: [TRANSFER, topic(POOL), topic(DEV)], data: amt(500) }, // чужой токен не считается
    ] };
  } };
  assert.deepEqual(await findDev(c, t), { wallet: DEV, tx: "0xaa", block: 100, boughtPct: 2, v: 2 });
});

test("Dev: нет события выпуска в блоке — null, ошибка сети пробрасывается", async () => {
  assert.deepEqual(await findDev({ async call() { return []; } }, t), { wallet: null, v: 2 });
  await assert.rejects(findDev({ async call() { throw new Error("429"); } }, t), /429/);
});

/* trades: [сек, код (1 покупка, 3 приход), токены, цена] */
const row = (wallet, trades, extra = {}) => ({ wallet, trades: JSON.stringify(trades), ntr: trades.length, remaining: 0, peak: 0, realized_usd: 0, priced_amount: 0, cost_usd: 0, unpriced_amount: 0, ...extra });

test("Early: первая покупка или приход не позже чем через минуту после первой покупки токена", () => {
  const rows = [
    row("a", [[1000, 1, 5, 1]]),                // первая покупка токена
    row("b", [[1059, 1, 5, 1]]),                // в пределах минуты
    row("c", [[1060, 1, 5, 1]]),                // ровно 60 секунд — входит
    row("d", [[1061, 1, 5, 1]]),                // позже
    row("e", [[990, 3, 5, 0], [5000, 1, 5, 1]]), // приход переводом до первой покупки
    row("f", [[2000, 3, 5, 0]]),                // приход позже минуты
    row("svc", [[1000, 1, 5, 1]]),              // служебный
  ];
  assert.deepEqual([...earlyOf(rows, { skip: (w) => w === "svc" })].sort(), ["a", "b", "c", "e"]);
  assert.deepEqual([...earlyOf([row("x", [[5, 3, 1, 0]])])], []); // без покупок в пуле окна нет
});

test("роли: Dev сильнее Early, Dev без позиции или служебный роли не получает", () => {
  const rows = [row("a", [[1000, 1, 5, 1]]), row("dev", [[1000, 1, 5, 1]])];
  const roles = launchRoles(rows, { wallet: "dev" });
  assert.equal(roles.get("dev"), "dev");
  assert.equal(roles.get("a"), "early");
  assert.equal(launchRoles(rows, { wallet: "нет в позициях" }).has("нет в позициях"), false);
  assert.equal(launchRoles(rows, { wallet: "dev" }, { skip: (w) => w === "dev" }).has("dev"), false);
  assert.equal(launchRoles(rows, { wallet: null }).size, 2);
});

test("схема: pin оставляет мелкий кошелёк и его кластер на схеме, не делая его помеченным", () => {
  const supply = 1000000;
  const mk = (wallet, peak) => row(wallet, [[1000, 1, peak, 1]], { peak, remaining: 0 });
  const rows = [mk("big", 5000), mk("tiny", 10), mk("tiny2", 10)];
  const links = new Map();
  const without = buildBubbles({ rows, links, supply, px: 1 });
  assert.deepEqual(without.clusters.map((c) => c.id), ["big"]); // мелкие (< 0,05 %) отсечены
  const withPin = buildBubbles({ rows, links, supply, px: 1, pin: new Map([["tiny", "dev"], ["tiny2", "early"]]) });
  assert.deepEqual(withPin.clusters.map((c) => [c.id, c.launch, c.labeled]).sort(), [["big", null, 0], ["tiny", "dev", 0], ["tiny2", "early", 0]]);
  assert.equal(withPin.clusters.find((c) => c.id === "tiny").wallets[0].launch, "dev");
});

test("окно поиска: выпуск после округлённого startBlock находится, старая запись «не найден» ищется заново", async () => {
  let range;
  const c = { async call(m, p) {
    if (m === "eth_getLogs") { range = [p[0].fromBlock, p[0].toBlock]; return [{ transactionHash: "0xaa", blockNumber: "0x13a0f6" }]; }
    if (m === "eth_getTransactionByHash") return { hash: "0xaa", from: DEV };
    return { logs: [] };
  } };
  const d = await findDev(c, { ...t, startBlock: 1_000_000 });
  assert.equal(d.block, 1_286_390);                                   // 0x13a0f6, а не startBlock
  assert.deepEqual(range, ["0xf4240", "0x" + (1_500_000).toString(16)]); // окно 500 000 блоков
  assert.equal(devKnown(null), false);
  assert.equal(devKnown({ wallet: null }), false);                    // запись старого поиска
  assert.equal(devKnown({ wallet: null, v: 2 }), true);
  assert.equal(devKnown({ wallet: DEV }), true);
});
