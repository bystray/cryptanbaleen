// Пузыри: кластеры по переводам, отсев хабов и слабых связей, роли и прибыль. Сеть не нужна.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBubbles, flowsOf, roleOf, BUBBLE_RULE, BUBBLE_KEEP_MAX } from "../src/bubbles.mjs";

const SUPPLY = 1_000_000_000;
const T = 1_796_320_000;
// позиция: куплено bought по цене 1e-6, продано sold, остаток remaining; transfers — дополнительные операции
const pos = (wallet, { bought = 0, sold = 0, remaining = 0, extra = [], realized = 0 } = {}) => {
  const trades = [];
  if (bought) trades.push([T, 1, bought, 1e-6, null]);
  if (sold) trades.push([T + 100, 2, sold, 2e-6, null]);
  trades.push(...extra);
  const cost = remaining * 1e-6;
  return { wallet, remaining, balance: remaining, peak: Math.max(bought, remaining), trades: JSON.stringify(trades), ntr: trades.length,
    cost_usd: cost, priced_amount: remaining, unpriced_amount: 0, realized_usd: realized };
};
const link = (s, d, tokens) => [s + "|" + d, [tokens, 1, T, T + 10]];
const M = 10_000_000; // 1 % эмиссии

test("связь по переводу склеивает два кошелька в один кластер, одиночка остаётся отдельно", () => {
  const rows = [pos("a", { bought: 5 * M, remaining: 5 * M }), pos("b", { remaining: 3 * M, extra: [[T + 5, 3, 3 * M, null, "a"]] }), pos("c", { bought: 2 * M, remaining: 2 * M })];
  const { clusters } = buildBubbles({ rows, links: new Map([link("a", "b", 3 * M)]), supply: SUPPLY, px: 2e-6 });
  assert.equal(clusters.length, 2);
  const pair = clusters.find((c) => c.size === 2);
  assert.deepEqual(pair.wallets.map((w) => w.wallet).sort(), ["a", "b"]);
  assert.equal(pair.id, "a");
  assert.ok(Math.abs(pair.sharePct - 8) < 1e-9);
  assert.equal(pair.edges.length, 1);
});

test("хаб (больше 20 контрагентов) и слабая связь кластер не склеивают", () => {
  const wallets = Array.from({ length: 22 }, (_, i) => "w" + i);
  const rows = [pos("hub", { remaining: M }), ...wallets.map((w) => pos(w, { bought: M, remaining: M }))];
  const links = new Map(wallets.map((w) => link("hub", w, M)));
  const { clusters, hubs } = buildBubbles({ rows, links, supply: SUPPLY, px: 1e-6 });
  assert.equal(hubs, 1);
  assert.ok(clusters.every((c) => c.size === 1));
  const weak = buildBubbles({ rows: [pos("a", { bought: M, remaining: M }), pos("b", { bought: M, remaining: M })], links: new Map([link("a", "b", 100)]), supply: SUPPLY, px: 1e-6 });
  assert.ok(weak.clusters.every((c) => c.size === 1));
});

test("служебный адрес и кошелёк меньше порога доли в ответ не попадают", () => {
  const rows = [pos("burn", { bought: 9 * M, remaining: 9 * M }), pos("dust", { bought: 1000, remaining: 1000 }), pos("a", { bought: M, remaining: M })];
  const { clusters } = buildBubbles({ rows, links: new Map(), supply: SUPPLY, px: 1e-6, skip: (w) => w === "burn" });
  assert.deepEqual(clusters.map((c) => c.id), ["a"]);
});

test("прибыль кластера: реализованная плюс открытая, суммой по кошелькам; сортировка по прибыли", () => {
  // a: купил 4M по 1e-6 ($4000), продал 2M по 2e-6 → реализовано +$2000? realized задаём явно; остаток 2M при курсе 2e-6 → открытая +$2000
  const rows = [pos("a", { bought: 4 * M, sold: 2 * M, remaining: 2 * M, realized: 2000 }), pos("b", { bought: 2 * M, remaining: 2 * M }), pos("loss", { bought: 3 * M, remaining: 3 * M })];
  const links = new Map([link("a", "b", M)]);
  const { clusters } = buildBubbles({ rows, links, supply: SUPPLY, px: 2e-6 });
  const pair = clusters[0];
  assert.equal(pair.size, 2);
  assert.ok(Math.abs(pair.realized - 2000) < 1e-6);
  assert.ok(Math.abs(pair.open - (2 * M * 2e-6 - 2 * M * 1e-6 + 2 * M * 2e-6 - 2 * M * 1e-6)) < 1e-6);
  assert.ok(pair.pnl > 0);
  const down = buildBubbles({ rows: [rows[2]], links: new Map(), supply: SUPPLY, px: 5e-7 }).clusters[0];
  assert.ok(down.pnl < 0 && down.ret < 0);
  assert.ok(clusters.map((c) => c.pnl).every((x, i, a) => i === 0 || a[i - 1] >= x));
});

test("роль: транзит — токены пришли переводом, холдер, вышел", () => {
  assert.equal(roleOf(flowsOf([[T, 3, 100, null, "a"]]), 100), "relay");
  assert.equal(roleOf(flowsOf([[T, 1, 100, 1e-6]]), 2000), "holder");
  assert.equal(roleOf(flowsOf([[T, 1, 100, 1e-6], [T + 1, 2, 100, 1e-6]]), 0), "exited");
  assert.equal(roleOf(flowsOf([[T, 1, 9000, 1e-6], [T + 1, 3, 1000, null, "a"]]), 5000), "holder");
  assert.equal(BUBBLE_RULE.hub, 20);
});

test("одиночек в ответ не больше maxSingles, самые прибыльные; кластеры из пары и более остаются все", () => {
  const rows = [pos("a", { bought: M, remaining: M }), pos("b", { bought: M, remaining: M }), ...["s1", "s2", "s3"].map((w, i) => pos(w, { bought: (i + 1) * M, remaining: (i + 1) * M }))];
  const r = buildBubbles({ rows, links: new Map([link("a", "b", M)]), supply: SUPPLY, px: 2e-6, rule: { ...BUBBLE_RULE, maxSingles: 2 } });
  assert.equal(r.singlesTotal, 3);
  assert.equal(r.clusters.filter((c) => c.size === 1).length, 2);
  assert.deepEqual(r.clusters.filter((c) => c.size === 1).map((c) => c.id), ["s3", "s2"]);
  assert.equal(r.clusters.filter((c) => c.size === 2).length, 1);
});

test("пик кластера не считает транзит дважды: a купил и передал b, b продал", () => {
  const rows = [
    pos("a", { bought: 5 * M, remaining: 0, extra: [[T + 5, 4, 5 * M, null, "b"]] }),
    pos("b", { remaining: 0, extra: [[T + 5, 3, 5 * M, null, "a"], [T + 50, 2, 5 * M, 2e-6, null]] }),
  ];
  const c = buildBubbles({ rows, links: new Map([link("a", "b", 5 * M)]), supply: SUPPLY, px: 2e-6 }).clusters[0];
  assert.equal(c.size, 2);
  assert.ok(Math.abs(c.peakPct - 5) < 1e-9, "пик 5 %, а не 10 %: " + c.peakPct);
});

test("порог связи по умолчанию — 0,05 % эмиссии", () => {
  assert.equal(BUBBLE_RULE.minEdge, 0.0005);
});

test("запрошенные кошельки (свои и помеченные): их кластер идёт в ответ без порога доли и обрезки одиночек, кошелёк помечен labeled", () => {
  const dust = pos("mine1", { bought: 1000, remaining: 1000 });                       // ниже порога доли
  const rows = [dust, pos("b", { bought: 3 * M, remaining: 3 * M }), pos("s1", { bought: 2 * M, remaining: 2 * M }), pos("s2", { bought: M, remaining: M })];
  const rule = { ...BUBBLE_RULE, maxSingles: 1 };
  const none = buildBubbles({ rows, links: new Map(), supply: SUPPLY, px: 2e-6, rule });
  assert.ok(!none.clusters.some((c) => c.id === "mine1"));
  const r = buildBubbles({ rows, links: new Map(), supply: SUPPLY, px: 2e-6, rule, keep: new Set(["mine1", "s2"]) });
  const asked = r.clusters.filter((c) => c.labeled);
  assert.deepEqual(asked.map((c) => c.id).sort(), ["mine1", "s2"]);
  assert.ok(asked.every((c) => c.labeled === 1 && c.wallets.some((w) => w.labeled)));
  assert.equal(r.clusters.filter((c) => !c.labeled).length, 1, "обычных одиночек по-прежнему не больше maxSingles");
});

test("метка labeled есть и у кластера из нескольких кошельков: считается, сколько запрошенных внутри", () => {
  const rows = [pos("a", { bought: 3 * M, remaining: 3 * M }), pos("b", { bought: 2 * M, remaining: 2 * M }), pos("c", { bought: M, remaining: M })];
  const links = new Map([link("a", "b", M), link("b", "c", M)]);
  const c = buildBubbles({ rows, links, supply: SUPPLY, px: 1e-6, keep: new Set(["a", "c", "zzz"]) }).clusters[0];
  assert.equal(c.size, 3);
  assert.equal(c.labeled, 2, "запрошенный адрес без позиции в счёт не идёт");
  assert.deepEqual(c.wallets.filter((w) => w.labeled).map((w) => w.wallet).sort(), ["a", "c"]);
  assert.equal(BUBBLE_KEEP_MAX, 100);
});
