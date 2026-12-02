// Служебные контракты запуска: получатели токена в транзакции создания пула с хуком площадки. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { findLaunchHolders } from "../src/discover.mjs";
import { keccak256 } from "../src/evm-sig.mjs";

const topic = (s) => "0x" + keccak256(s).toString("hex");
const INITIALIZE = topic("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)");
const TRANSFER = topic("Transfer(address,address,uint256)");
const T32 = (a) => "0x" + a.slice(2).padStart(64, "0");
const A = (c) => "0x" + c.repeat(40);
const TOKEN = A("a"), MANAGER = A("b"), HOOK = A("c"), CURVE = A("d"), LOCKER = A("1"), HELPER = A("2"), WALLET = A("3"), SMART = A("4");

/* транзакция создания: токен уходит хранилищу, помощнику, менеджеру пула, обычному кошельку и смарт-аккаунту; код — по таблице */
function chain({ hook = HOOK } = {}) {
  const transfer = (to) => ({ address: TOKEN, topics: [TRANSFER, T32(A("9")), T32(to)], data: "0x1" });
  const code = { [LOCKER]: 1969, [HELPER]: 4402, [WALLET]: 0, [SMART]: 23 };
  return {
    call: async (m, p) => {
      if (m === "eth_getLogs") {
        const init = { address: MANAGER, blockNumber: "0xf4240", transactionHash: "0xtx", topics: [INITIALIZE, T32(A("5")), T32("0x" + "0".repeat(40)), T32(TOKEN)], data: "0x" + "0".repeat(128) + "0".repeat(24) + hook.slice(2) + "0".repeat(64) };
        return p[0].topics[0] === INITIALIZE ? [init] : [];
      }
      if (m === "eth_getTransactionReceipt") return { logs: [LOCKER, HELPER, MANAGER, WALLET, SMART, CURVE, TOKEN].map(transfer).concat([{ address: A("e"), topics: [TRANSFER, T32(A("9")), T32(A("6"))], data: "0x1" }]) };
      if (m === "eth_getCode") return "0x" + "60".repeat(code[p[0]] ?? 0);
      throw new Error("неожиданный вызов " + m);
    },
  };
}
const ask = (c) => findLaunchHolders(c, { manager: MANAGER, launchHook: HOOK, token: TOKEN, curve: CURVE, from: 1_000_000, to: 2_000_000 });

test("хранилище запуска и помощник — служебные; обычный кошелёк, смарт-аккаунт, менеджер, кривая и чужие токены — нет", async () => {
  assert.deepEqual((await ask(chain())).sort(), [HELPER, LOCKER].sort());
});

test("пул без хука площадки не считается запуском", async () => {
  assert.deepEqual(await ask(chain({ hook: A("f") })), []);
});

test("без менеджера или хука искать нечего", async () => {
  assert.deepEqual(await findLaunchHolders(chain().call && chain(), { manager: null, launchHook: HOOK, token: TOKEN, from: 0, to: 1 }), []);
});
