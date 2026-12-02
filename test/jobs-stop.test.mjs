import test from "node:test";
import assert from "node:assert/strict";
import { makeJobs } from "../src/jobs.mjs";

test("stop снимает идущий расчёт и ждёт его остановки", async () => {
  const jobs = makeJobs(async (key, { progress }) => { for (;;) { progress.checkpoint(); await new Promise((r) => setTimeout(r, 5)); } });
  const p = jobs.start("t").catch((e) => e);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(jobs.state("t").running, true);
  assert.equal(await jobs.stop("t", 2000), true);
  assert.equal(jobs.state("t").running, false);
  assert.equal((await p).cancelled, true);
});

test("stop без идущего расчёта — сразу true", async () => {
  assert.equal(await makeJobs(async () => {}).stop("нет"), true);
});
