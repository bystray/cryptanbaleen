// Правила меток на странице: выбор метки кошелька, список подписанных кошельков схемы и подпись плашки. Без сети и браузера.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickLabels, shownLabel, labeledWallets, categoryCounts, categorySummary, categoryName, labelPeople, viewAsPeople } from "../server/public/labels-core.js";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), C = "0x" + "c".repeat(40), D = "0x" + "d".repeat(40);
const lab = (wallet, name, category, extra = {}) => ({ wallet, token: null, name, category, note: "", link: "", public: false, ...extra });
const data = {
  signedIn: true,
  own: [lab(A, "Мой друг", "friend"), lab(A, "Для HYENA", "other", { token: "hyena" }), lab(B, "Биржа?", "service")],
  shared: [lab(A, "Общая", "team", { public: true }), lab(C, "Команда", "team", { public: true }), lab(D, "Bot", "bot", { public: true })],
};

test("метка кошелька: на токен важнее, чем на все токены; своя важнее открытой", () => {
  assert.equal(shownLabel(data, A, "hyena").name, "Для HYENA");
  assert.equal(shownLabel(data, A, "bell").name, "Мой друг");
  assert.equal(pickLabels(data, A, "bell").open.name, "Общая");
  assert.equal(shownLabel(data, C, "hyena").name, "Команда");
  assert.equal(shownLabel(data, "0x" + "e".repeat(40), "hyena"), null);
});

test("подписанные кошельки схемы: один раз, от крупных к мелким, только с метками; без входа пусто", () => {
  const reg = [{ a: B, pct: 1 }, { a: "0x" + "e".repeat(40), pct: 9 }, { a: A, pct: 5 }, { a: A, pct: 5, type: "повтор" }, { a: C, pct: 3 }, { a: D, pct: 0.2 }];
  const list = labeledWallets(reg, data, "hyena");
  assert.deepEqual(list.map((x) => [x.hit.a === A ? "A" : x.hit.a === B ? "B" : x.hit.a === C ? "C" : "D", x.label.name]), [["A", "Для HYENA"], ["C", "Команда"], ["B", "Биржа?"], ["D", "Bot"]]);
  assert.deepEqual(labeledWallets(reg, { ...data, signedIn: false }, "hyena"), []);
  assert.deepEqual(labeledWallets([], data, "hyena"), []);
  assert.deepEqual(labeledWallets(reg, null, "hyena"), []);
});

test("плашка: число кошельков по категориям в порядке списка и короткая подпись", () => {
  const list = labeledWallets([{ a: A, pct: 5 }, { a: B, pct: 4 }, { a: C, pct: 3 }, { a: D, pct: 2 }], data, "bell");
  const counts = categoryCounts(list);
  assert.deepEqual(counts, [["friend", 1], ["team", 1], ["bot", 1], ["service", 1]]);
  assert.equal(categorySummary(counts), "Acquaintance 1 · Team 1 · Bot 1 …");
  assert.equal(categorySummary(counts.slice(0, 2)), "Acquaintance 1 · Team 1");
  assert.equal(categorySummary([["service", 2]]), "Exchange 2");
  assert.deepEqual(categoryCounts([]), []);
  const profile = labeledWallets([{ a: A, pct: 1 }], { signedIn: true, own: [{ wallet: A, token: null, name: "ник", category: "profile" }], shared: [] }, "hyena");
  assert.equal(categorySummary(categoryCounts(profile)), "Social 1");
  assert.equal(categoryName("profile"), "Social profile");
});

test("люди для формы метки: по ссылке на профиль, без ссылки по имени, текущий кошелёк не считается", () => {
  const url = "https://fomo.family/profile/rj";
  const d = {
    own: [lab(A, "rj", "profile", { profile: url }), lab(B, "RJ", "watch"), lab(C, "другой ник", "other", { profile: url + "/" })],
    shared: [lab(A, "rj", "profile", { profile: url }), lab(D, "bob", "bot")],
  };
  assert.deepEqual(labelPeople(d), [
    { title: "bob · 1 wallet", name: "bob", category: "bot", profile: "", wallets: 1 },
    { title: "rj · 3 wallets · fomo.family/profile/rj", name: "rj", category: "profile", profile: url, wallets: 3 },
  ]);
  assert.deepEqual(labelPeople(d, D).map((p) => p.name), ["rj"]);
  assert.deepEqual(labelPeople(null), []);
});

test("смотреть как: у человека те же группы, что в форме метки, плюс адреса его кошельков без повторов", () => {
  const url = "https://fomo.family/profile/rj";
  const d = {
    own: [lab(A, "rj", "profile", { profile: url }), lab(B, "RJ", "watch"), lab(C, "другой ник", "other", { profile: url + "/" })],
    shared: [lab(A, "rj", "profile", { profile: url }), lab(D, "bob", "bot")],
  };
  assert.deepEqual(viewAsPeople(d).map((p) => [p.name, p.addrs]), [["bob", [D]], ["rj", [A, B, C]]]);
  assert.ok(!("addrs" in labelPeople(d)[0]), "форма метки адресов не получает");
  assert.deepEqual(viewAsPeople(null), []);
});
