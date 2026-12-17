// Реестр фигур: правила классификации, границы движений и то, что CSS фигур со значениями по умолчанию остался прежним. Без сети и браузера.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, mechKind, SPECIES, MOTIONS, defaultMotions, cleanMotions, motionParts, WHALE_PCT, BARRACUDA_PCT } from "../server/public/figures/registry.js";

test("органические: кит от 1 % сейчас, дельфин — пик от 1 %, сейчас меньше, иначе рыбка", () => {
  assert.equal(classify({ hasEntry: true, pct: 1, peakPct: 1 }).species, "whale");
  assert.equal(classify({ hasEntry: true, pct: 5, peakPct: 5 }).species, "whale");
  assert.equal(classify({ hasEntry: true, pct: 0.4, peakPct: 2 }).species, "dolphin");
  assert.equal(classify({ hasEntry: true, pct: 0.99, peakPct: 0.99 }).species, "fish");
  assert.equal(classify({ hasEntry: true, pct: 0, peakPct: 0 }).origin, "organic");
});

test("механические: размер по остатку, у вышедших по пику; пороги 1 % и 0,3 %", () => {
  assert.deepEqual([mechKind(1), mechKind(0.99), mechKind(0.3), mechKind(0.29), mechKind(0)], ["shark", "barracuda", "barracuda", "drone", "drone"]);
  const held = classify({ pct: 0.5, peakPct: 3 }), gone = classify({ pct: 0.5, peakPct: 3, exited: true });
  assert.deepEqual([held.species, held.size, held.origin], ["mech-barracuda", 0.5, "mechanical"]);
  assert.deepEqual([gone.species, gone.size], ["mech-shark", 3]);
});

test("неизвестный источник — медуза, что бы ни было с ценой входа", () => {
  assert.equal(classify({ unknown: true, hasEntry: true, pct: 9 }).species, "mech-jelly");
  assert.equal(classify({ unknown: true }).origin, "unknown");
});

test("у каждого вида есть происхождение и правило словами, пороги в правилах совпадают с константами", () => {
  for (const [id, s] of Object.entries(SPECIES)) assert.ok(s.origin && s.name && s.rule, id);
  assert.match(SPECIES["mech-drone"].rule, new RegExp(String(BARRACUDA_PCT)));
  assert.match(SPECIES.whale.rule, new RegExp(String(WHALE_PCT)));
  for (const r of [classify({ hasEntry: true, pct: 2 }), classify({ pct: 1 }), classify({ unknown: true })]) assert.equal(r.rule, SPECIES[r.species].rule);
});

test("значения движений по умолчанию лежат в своих границах, у каждого параметра есть подпись", () => {
  const d = defaultMotions();
  for (const [id, m] of Object.entries(MOTIONS)) for (const [k, p] of Object.entries(m.params)) {
    assert.ok(p.label && p.step > 0, id + "." + k);
    assert.ok(d[id][k] >= p.min && d[id][k] <= p.max, id + "." + k + " по умолчанию вне границ");
  }
  assert.deepEqual(cleanMotions(null), d);
});

test("cleanMotions: пропущенное — по умолчанию; чужое, не число и вне границ — ошибка 400; мягкий режим правит молча", () => {
  const r = cleanMotions({ tail: { angle: 20 } });
  assert.equal(r.tail.angle, 20);
  assert.equal(r.tail.speed, 1);
  assert.equal(r.bob.amp, 1);
  for (const bad of [{ nope: {} }, { tail: { nope: 1 } }, { tail: { angle: "20" } }, { tail: { angle: NaN } }, { tail: { angle: -1 } }, { tail: { angle: 99 } }, { tail: 5 }, [], "x"])
    assert.throws(() => cleanMotions(bad), (e) => e.code === 400, JSON.stringify(bad));
  const soft = cleanMotions({ tail: { angle: 999, speed: "x" }, nope: 1, bob: { zzz: 1 } }, { strict: false });
  assert.equal(soft.tail.angle, MOTIONS.tail.params.angle.max);
  assert.equal(soft.tail.speed, 1);
  assert.deepEqual(Object.keys(soft), Object.keys(defaultMotions()));
});

test("CSS не принимает ничего, кроме чисел: имя движения с кодом не доходит до стилей", () => {
  assert.throws(() => cleanMotions({ tail: { angle: "1}body{display:none" } }), (e) => e.code === 400);
  const css = Object.values(motionParts(cleanMotions({ tail: { angle: 20, speed: 2 } }))).join("");
  assert.doesNotMatch(css, /undefined|NaN|\[object/);
});

test("значения по умолчанию дают прежние строки CSS; правка меняется ровно в своём движении", () => {
  const p = motionParts(defaultMotions());
  assert.equal(p.ftailKey, "@keyframes bay-ftail{0%,100%{transform:rotate(calc(-13deg * var(--k,1)))}50%{transform:rotate(calc(13deg * var(--k,1)))}}");
  assert.equal(p.fbodyRule, ".bay-fbody{transform-origin:56% 50%;animation:bay-fbody var(--w,0.8s) ease-in-out infinite;animation-delay:calc(var(--s,0s) - var(--w,0.8s) * 0.5)}");
  assert.equal(p.dartKey, "@keyframes bay-dart{0%,100%{translate:0 0}12%{translate:calc(var(--a,2px) * 2) 0}}");
  assert.equal(p.jpulseKey, "@keyframes bay-jpulse{0%,100%{transform:scale(1,1)}50%{transform:scale(1.08,.92)}}");
  assert.equal(p.fountDur, "3.2s");
  const q = motionParts(cleanMotions({ tail: { angle: 20, speed: 2 }, rudders: { angle: 14 } }));
  assert.match(q.ftailKey, /rotate\(calc\(-20deg/);
  assert.match(q.ftailRule, /animation:bay-ftail calc\(var\(--w,0\.8s\) \/ 2\)/);
  assert.match(q.rudKeys, /rotate\(-14deg\)\}to\{transform:rotate\(14deg\)\}\}@keyframes bay-mr-b\{from\{transform:rotate\(-10deg\)/);
  for (const k of Object.keys(p)) if (!["ftailKey", "ftailRule", "rudKeys"].includes(k)) assert.equal(q[k], p[k], k + " не должен меняться");
});

// Числа залива и реестра не должны разойтись: bay-app.js держит свои копии, пока их не вынесли сюда.
import { readFileSync } from "node:fs";
import { FISH_MIN } from "../src/changes.mjs";
import { FISH_MIN_PCT, WHALE_DIR_MIN, WHALE_PITCH, FISH_PITCH_MAX, DOLPHIN_LEAP_MIN, isShown, whaleDir, fishDir } from "../server/public/figures/registry.js";

test("порог видимости и числа направления совпадают с заливом", () => {
  assert.equal(FISH_MIN_PCT, FISH_MIN * 100);
  const src = readFileSync(new URL("../server/public/bay-app.js", import.meta.url), "utf8");
  const m = src.match(/const WHALE_DIR_MIN = ([\d.]+), WHALE_PITCH = \[(\d+), (\d+)\], FISH_PITCH_MAX = (\d+), DOLPHIN_LEAP_MIN = ([\d.]+);/);
  assert.ok(m, "строка с константами направления не найдена в bay-app.js");
  assert.deepEqual([+m[1], +m[2], +m[3], +m[4], +m[5]], [WHALE_DIR_MIN, WHALE_PITCH[0], WHALE_PITCH[1], FISH_PITCH_MAX, DOLPHIN_LEAP_MIN]);
});

test("isShown: ниже порога не рисуется; вышедший механический — только с пиком ≥ 1 %", () => {
  assert.equal(isShown({ hasEntry: true, pct: 0.04 }), false);
  assert.equal(isShown({ hasEntry: true, pct: 0.05 }), true);
  assert.equal(isShown({ hasEntry: false, pct: 0, peakPct: 0.9, exited: true }), false);
  assert.equal(isShown({ hasEntry: false, pct: 0, peakPct: 1, exited: true }), true);
  assert.equal(isShown({ hasEntry: false, pct: 0.2, peakPct: 0.2 }), true);
});

test("whaleDir / fishDir: фонтан, наклон, прыжок дельфина", () => {
  assert.deepEqual(whaleDir({ buys: 9, sells: 1 }), { fountain: true, pitch: 0 });
  assert.equal(whaleDir({ buys: 5, sells: 5 }), null);
  assert.equal(whaleDir({ buys: 0, sells: 0 }), null);
  assert.equal(whaleDir({ buys: 0, sells: 10 }).pitch, 65);
  assert.equal(whaleDir({ buys: 4, sells: 6 }).pitch, 30);
  assert.equal(fishDir({ buys: 5, sells: 5 }), null);
  assert.equal(fishDir({ buys: 1, sells: 9 }).pitch, 20);
  assert.equal(fishDir({ buys: 9, sells: 1 }, true).leap, true);
  assert.equal(fishDir({ buys: 9, sells: 1 }, false).leap, false);
});

import { VECTOR, BUDGET, checkVector } from "../server/public/figures/vector/index.js";
test("векторные персонажи: ключи — виды из реестра, у каждого есть build и ratio", () => {
  for (const [id, m] of Object.entries(VECTOR)) { assert.ok(SPECIES[id], "нет такого вида: " + id); assert.equal(checkVector(m), null, id); }
  assert.equal(checkVector({}), "no build()");
  assert.equal(checkVector({ build() {} }), "no ratio");
  assert.equal(checkVector({ build() {}, ratio: 0.5 }), null);
  assert.ok(BUDGET.elements > 0 && BUDGET.anims > 0);
});
