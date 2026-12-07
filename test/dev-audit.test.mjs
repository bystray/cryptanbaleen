// Анализ создателя (вкладка Dev): чистая часть без сети — доля, получатели, признаки; разбор транзакций Solana.
import { test } from "node:test";
import assert from "node:assert/strict";
import { shareOf, recipientsOf, flagsOf } from "../src/dev-audit.mjs";
import { mintsCreated, solDeltas } from "../src/dev-audit-solana.mjs";
import { deadLaunch, l1Address } from "../src/dev-audit-evm.mjs";

test("адрес отправителя в родительской сети по сдвигу L1→L2 (пополнение Fuel на Elysium)", () => {
  assert.equal(l1Address("0x183ae2a4716d9f7dd17858d5d504426d2286a908"), "0x0729e2a4716d9f7dd17858d5d504426d228697f7");
});
import { makeMemoryJournal } from "../src/jobs.mjs";

const SUPPLY = 1_000_000;
const DEV = "0xdev", A = "0xaaa", B = "0xbbb", C = "0xccc", DEAD = "0x000000000000000000000000000000000000dead";
/* операции: [сек, код (1 покупка, 2 продажа, 3 приход, 4 уход), токены, цена, контрагент] */
const row = (wallet, trades, extra = {}) => ({ wallet, trades: JSON.stringify(trades), ntr: trades.length, remaining: 0, balance: 0, peak: 0, cost_usd: 0, priced_amount: 0, realized_usd: 0, unpriced_amount: 0, ...extra });

const rows = [
  row(DEV, [[100, 1, 100_000, 0.001], [200, 4, 30_000, 0, A], [210, 4, 20_000, 0, B], [220, 4, 10_000, 0, DEAD], [300, 2, 20_000, 0.002]], { remaining: 20_000, balance: 20_000, peak: 100_000, realized_usd: 20 }),
  row(A, [[200, 3, 30_000, 0, DEV], [400, 2, 30_000, 0.002]], { realized_usd: 60 }),                 // получил и сразу продал
  row(B, [[210, 3, 20_000, 0, DEV], [500, 4, 20_000, 0, C]]),                                         // передал дальше
  row(C, [[500, 3, 20_000, 0, B]], { remaining: 20_000, balance: 20_000 }),
];
const links = new Map([[DEV + "|" + A, [30_000, 1, 200, 200]], [DEV + "|" + B, [20_000, 1, 210, 210]], [DEV + "|" + DEAD, [10_000, 1, 220, 220]], [B + "|" + C, [20_000, 1, 500, 500]]]);
const byWallet = new Map(rows.map((r) => [r.wallet, r]));

test("доля dev: куплено, продано, роздано, сожжено и продажи через посредника", () => {
  const s = shareOf({ dev: DEV, rows, links, supply: SUPPLY, px: 0.002, burnAddrs: new Set([DEAD]), relayWindowRows: byWallet });
  assert.equal(s.inData, true);
  assert.equal(s.boughtPct, 10);
  assert.equal(s.soldPct, 2);
  assert.equal(s.burnedPct, 1);
  assert.equal(s.sentPct, 5);                    // переведено кошелькам без сожжённого
  assert.equal(s.relaySoldPct, 3);               // A продал всё присланное
  assert.equal(s.remainingPct, 2);
  assert.ok(Math.abs(s.soldShare - 0.5) < 1e-9); // (20k сам + 30k через A) / 100k
  assert.deepEqual(s.out.map((o) => o.wallet).sort(), [A, B]);
});

test("получатели: кто продал, кто передал дальше", () => {
  const s = shareOf({ dev: DEV, rows, links, supply: SUPPLY, px: 0.002, burnAddrs: new Set([DEAD]), relayWindowRows: byWallet });
  const r = recipientsOf({ out: s.out, rows, links, supply: SUPPLY, px: 0.002 });
  assert.equal(r.count, 2);
  const a = r.list.find((x) => x.wallet === A), b = r.list.find((x) => x.wallet === B);
  assert.equal(a.fate, "sold");
  assert.equal(b.fate, "passed");
  assert.equal(b.onward, 1);
  assert.ok(Math.abs(r.soldShare - 0.6) < 1e-9);
});

test("dev без позиции в токене: доля пустая, но получатели по связям есть", () => {
  const s = shareOf({ dev: "0xnone", rows, links: new Map([["0xnone|" + A, [5_000, 1, 1, 1]]]), supply: SUPPLY, px: null });
  assert.equal(s.inData, false);
  assert.equal(s.sentPct, 0.5);
  assert.equal(s.out.length, 1);
});

test("признаки: вывод «осторожно» только при двух группах предупреждений", () => {
  const share = { inData: true, soldShare: 0.9, relaySoldPct: 0, burnedPct: 0 };
  assert.equal(flagsOf({ share }).caution, false);
  const recipients = { count: 5, soldShare: 0.8 };
  const both = flagsOf({ share, recipients });
  assert.equal(both.caution, true);
  assert.deepEqual(both.groups.sort(), ["share", "spread"]);
  const launches = { list: [{ self: true }, { self: false, dead: true }, { self: false, dead: true }] };
  assert.ok(flagsOf({ launches }).flags.some((f) => f.group === "launches" && f.level === "warn"));
  assert.ok(flagsOf({ money: { funder: { sharedDevs: 2 }, inTotal: 0 } }).flags.some((f) => f.group === "money"));
});

test("запуск без торгов: нет пула на GeckoTerminal или ликвидность меньше $100", () => {
  assert.equal(deadLaunch(null), true);
  assert.equal(deadLaunch({ reserveUsd: 50 }), true);
  assert.equal(deadLaunch({ reserveUsd: 5000 }), false);
});

test("Solana: новые mint и изменения SOL по разобранной транзакции", () => {
  const tx = {
    transaction: { message: { accountKeys: [{ pubkey: "Dev", signer: true }, { pubkey: "Mint1" }, { pubkey: "Funder" }],
      instructions: [{ program: "system", parsed: { type: "createAccount" } }] } },
    meta: { preBalances: [1e9, 0, 5e9], postBalances: [0.5e9, 0.0015e9, 5.4985e9],
      innerInstructions: [{ instructions: [{ program: "spl-token", parsed: { type: "initializeMint2", info: { mint: "Mint1" } } }] }] },
  };
  assert.deepEqual(mintsCreated(tx), ["Mint1"]);
  const d = solDeltas(tx);
  assert.equal(d.get("Dev"), -0.5);
  assert.ok(Math.abs(d.get("Funder") - 0.4985) < 1e-9);
});

test("журнал: анализ dev не считается последним расчётом токена", async () => {
  const j = makeMemoryJournal();
  await j.create({ kind: "refresh", token_key: "x" });
  await j.create({ kind: "dev", token_key: "x" });
  assert.equal((await j.lastByToken()).x.kind, "refresh");
  assert.equal((await j.lastByToken({ kind: "dev" })).x.kind, "dev");
});
