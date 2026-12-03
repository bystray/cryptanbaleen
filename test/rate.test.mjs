// Курс по часовым свечам на краю ряда. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { linearRate } from "../src/stream.mjs";

const H = 3_600_000, MIN = 60_000;
const rate = linearRate([[H, 10], [2 * H, 20], [3 * H, 22]]);

test("внутри ряда и в час последней свечи курс линейный", () => {
  assert.equal(rate(1.5 * H), 15);
  assert.equal(rate(3 * H + 30 * MIN), 23);
});

test("свеча нового часа опаздывает: 15 минут держится значение на конец часа", () => {
  assert.equal(rate(4 * H), 24);
  assert.equal(rate(4 * H + 9_000), 24);
  assert.equal(rate(4 * H + 15 * MIN - 1), 24);
});

test("дальше запаса и раньше ряда — ошибка", () => {
  assert.throws(() => rate(4 * H + 15 * MIN), /time after the rate series/);
  assert.throws(() => rate(H), /time before the rate series/);
});
