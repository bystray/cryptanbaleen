// Журнал задач: этапы и ход, снятие, восстановление после перезапуска; сохранённый список подписей Solana; остатки на начало окна.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeJobs, makeMemoryJournal, makeProgress } from "../src/jobs.mjs";
import { listSignatures } from "../src/solana-load.mjs";
import { openingRecord } from "../src/solana-service.mjs";

const tick = () => new Promise((r) => setImmediate(r));

test("задача пишет этапы и ход в журнал и закрывается с итогом", async () => {
  const journal = makeMemoryJournal();
  const jobs = makeJobs(async (key, { progress }) => {
    await progress.plan([["a", "Первый", "штук"], ["b", "Второй"]]);
    await progress.start("a", { total: 10 });
    for (let i = 1; i <= 10; i++) progress.set("a", { done: i });
    await progress.done("a");
    await progress.start("b"); await progress.done("b", "ок");
    return { rows: 3 };
  }, { journal, kindOf: () => "build", addressOf: () => "0xabc" });
  assert.deepEqual(await jobs.start("tok", { source: "admin", by: "0x1" }), { rows: 3 });
  const [j] = await journal.list();
  assert.deepEqual([j.kind, j.token_key, j.address, j.status, j.requested_by, j.result], ["build", "tok", "0xabc", "done", "0x1", { rows: 3 }]);
  assert.deepEqual(j.steps.map((s) => [s.key, s.status, s.done, s.total, s.unit]), [["a", "done", 10, 10, "штук"], ["b", "done", null, null, null]]);
  assert.equal(j.steps[1].note, "ок");
});

test("ошибка отмечает текущий этап и задачу; снятие останавливает на отметке хода", async () => {
  const journal = makeMemoryJournal();
  let release;
  const jobs = makeJobs(async (key, { progress }) => {
    await progress.plan([["load", "Загрузка"]]);
    await progress.start("load", { total: 5 });
    if (key === "bad") throw new Error("узел недоступен");
    await new Promise((r) => { release = r; });
    progress.checkpoint();
    return {};
  }, { journal, kindOf: () => "refresh" });
  await assert.rejects(jobs.start("bad"), /узел недоступен/);
  const bad = (await journal.list()).find((j) => j.token_key === "bad");
  assert.deepEqual([bad.status, bad.error, bad.steps[0].status, bad.steps[0].note], ["failed", "узел недоступен", "failed", "узел недоступен"]);

  const p = jobs.start("slow");
  await tick(); await tick();
  const id = jobs.state("slow").id;
  assert.equal(await jobs.cancel(id), true);
  release();
  await assert.rejects(p, (e) => e.cancelled === true);
  const j = await journal.get(id);
  assert.equal(j.status, "cancelled");
  assert.equal(await jobs.cancel(id), false, "законченную задачу снять нельзя");
});

test("после перезапуска идущие задачи прерваны, первые расчёты продолжаются, дочитки таймера — нет, не больше трёх попыток", async () => {
  const journal = makeMemoryJournal();
  const mk = (job) => journal.create({ status: "running", ...job });
  const build = await mk({ kind: "build", token_key: "zol", source: "admin" });
  await mk({ kind: "refresh", token_key: "pacc", source: "timer" });
  await mk({ kind: "build", token_key: "gone", source: "admin" });
  await mk({ kind: "build", token_key: "loop", source: "resume", attempt: 3 });
  const disc = await mk({ kind: "discover", address: "AQfw", source: "admin" });
  const started = [], discovered = [];
  const jobs = makeJobs(async (key) => { started.push(key); return {}; }, { journal, kindOf: () => "build" });
  const r = await jobs.recover({ exists: (k) => k !== "gone", resumeDiscover: (j) => discovered.push(j.address) });
  await tick(); await tick();
  assert.equal(r.interrupted, 5);
  assert.deepEqual(started, ["zol"]);
  assert.deepEqual(discovered, ["AQfw"]);
  assert.equal((await journal.get(build)).status, "interrupted");
  assert.equal((await journal.get(disc)).status, "interrupted");
  const resumed = (await journal.list()).find((j) => j.resumed_from === build);
  assert.deepEqual([resumed.source, resumed.attempt, resumed.status], ["resume", 2, "done"]);
});

test("сбой записи хода не роняет расчёт", async () => {
  const broken = { ...makeMemoryJournal(), step: async () => { throw new Error("база недоступна"); }, plan: async () => { throw new Error("база недоступна"); } };
  const p = makeProgress(broken, 1, { every: 0 });
  await p.plan([["a", "A"]]);
  await p.start("a", { total: 2 });
  await p.set("a", { done: 1 });
  await p.done("a");
  await p.close();
});

/** Узел Solana по записанной истории: подписи от новых к старым, страницами по limit. */
function fakeSol(history) {
  const calls = [];
  return {
    calls,
    async official(method, [, { limit, before, until }]) {
      calls.push({ before, until });
      let list = history.slice();
      if (until) list = list.slice(0, list.findIndex((s) => s.signature === until));
      if (before) list = list.slice(list.findIndex((s) => s.signature === before) + 1);
      return list.slice(0, limit);
    },
  };
}
const sigs = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ signature: "s" + (from + n - i), slot: from + n - i, blockTime: 1000 + from + n - i, err: null }));

test("список подписей сохраняется: обрыв продолжает с места остановки, следующий запуск читает только новые", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "baleen-sigs-")), "m.sigs.jsonl");
  const history = sigs(2500);
  // обрыв: вторая страница не приходит
  let n = 0;
  const flaky = fakeSol(history), orig = flaky.official;
  flaky.official = async (...a) => { if (++n === 2) throw new Error("обрыв"); return orig(...a); };
  await assert.rejects(listSignatures(flaky, "m", { file }), /обрыв/);
  const sol = fakeSol(history);
  const all = await listSignatures(sol, "m", { file });
  assert.equal(all.length, 2500);
  assert.equal(all[0].signature, "s1");
  assert.equal(all.at(-1).signature, "s2500");
  assert.equal(sol.calls[0].before, "s1501", "продолжение с последней сохранённой подписи");
  // новые подписи: читается только то, что новее известной
  const sol2 = fakeSol([...sigs(30, 2500), ...history]);
  const all2 = await listSignatures(sol2, "m", { file });
  assert.equal(all2.length, 2530);
  assert.equal(all2.at(-1).signature, "s2530");
  assert.deepEqual(sol2.calls.map((c) => c.until), ["s2500"]);
});

test("окно истории: подписи старше начала окна не читаются и не отдаются", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "baleen-sigs-")), "m.sigs.jsonl");
  const sol = fakeSol(sigs(5000));
  const all = await listSignatures(sol, "m", { file, sinceSec: 1000 + 4200 });
  assert.equal(all.length, 801);
  assert.equal(all[0].signature, "s4200");
  assert.equal(sol.calls.filter((c) => !c.until).length, 1, "вглубь хватило одной страницы");
});

test("остатки на начало окна: баланс на цепи минус движение внутри окна, без площадок", () => {
  const mint = "M";
  const records = [{ slot: 10, t: 100, tok: [["a", mint, 5], ["pool", mint, -5]] }, { slot: 11, t: 101, tok: [["b", mint, -2], ["pool", mint, 2]] }];
  const chain = new Map([["a", 5], ["b", 8], ["c", 3], ["pool", 100]]);
  const rec = openingRecord(records, chain, { mint, venues: new Set(["pool"]), since: 99 });
  assert.deepEqual(rec.tok, [["b", mint, 10], ["c", mint, 3]]);
  assert.deepEqual([rec.slot, rec.t], [9, 99]);
});
