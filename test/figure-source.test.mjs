// Архив исходников фигуры: zip читается обратно, README описывает вид, в архиве всё, что нужно, чтобы поправить движения.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeZip, crc32 } from "../server/public/figures/zip.js";
import { buildSource, buildVectorSource, buildGuardianSource, readmeFor, sourceFiles } from "../server/public/figures/source.js";
import { SPECIES, MOTIONS, SPECIES_MOTIONS, defaultMotions } from "../server/public/figures/registry.js";

// bay-fig.js рассчитан на браузер: до его загрузки подставляем пустые заглушки того, что он трогает при загрузке модуля
const noop = () => {};
const el = () => ({ style: {}, dataset: {}, classList: { add: noop, remove: noop, toggle: noop }, setAttribute: noop, appendChild: noop, addEventListener: noop, remove: noop });
Object.assign(globalThis, { window: globalThis, addEventListener: noop, matchMedia: () => ({ matches: false, addEventListener: noop, addListener: noop }), localStorage: { getItem: () => null, setItem: noop },
  document: { head: el(), body: el(), documentElement: el(), createElement: el, getElementById: () => null, querySelector: () => null, addEventListener: noop, hidden: false } });
const { bayRig, bayCss } = await import("../server/public/bay-fig.js");

const PUB = fileURLToPath(new URL("../server/public", import.meta.url));
const get = async (u) => new Uint8Array(readFileSync(PUB + u));
const dec = new TextDecoder();

/** Читает zip обратно (только «без сжатия») и проверяет контрольные суммы. */
function readZip(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const end = u8.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50, "нет конца архива");
  const n = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = {};
  for (let i = 0; i < n; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const ln = v.getUint16(off + 26, true), data = u8.subarray(off + 30 + ln + 0 + nl - nl, off + 30 + nl + v.getUint16(off + 28, true) + size);
    assert.equal(crc32(data), crc, name);
    out[name] = data; p += 46 + nl;
  }
  return out;
}

const env = (extra = {}) => ({ get, values: defaultMotions(), version: 0, at: null, rig: bayRig(), css: bayCss(), now: new Date("2026-12-17T10:00:00Z"), ...extra });

test("zip: файлы читаются обратно, суммы сходятся, кириллица в имени и содержимом", () => {
  const z = readZip(makeZip([{ name: "a/б.txt", data: "привет" }, { name: "b.bin", data: new Uint8Array([1, 2, 3]) }]));
  assert.equal(dec.decode(z["a/б.txt"]), "привет");
  assert.deepEqual([...z["b.bin"]], [1, 2, 3]);
});

test("у каждого вида в SPECIES_MOTIONS только настоящие движения", () => {
  assert.deepEqual(Object.keys(SPECIES_MOTIONS).sort(), Object.keys(SPECIES).sort());
  for (const [id, ms] of Object.entries(SPECIES_MOTIONS)) for (const m of ms) assert.ok(MOTIONS[m], id + ": " + m);
});

test("архив вида: README, rig, движения, CSS, манифест и картинки обоих наборов", async () => {
  for (const id of Object.keys(SPECIES)) {
    const { name, bytes } = await buildSource(id, env());
    assert.equal(name, "baleen-figure-" + id + ".zip");
    const z = readZip(bytes);
    for (const f of ["README.md", "rig.json", "motions.json", "bay-figures.css", "manifest.json"]) assert.ok(z[f], id + ": нет " + f);
    const readmeText = dec.decode(z["README.md"]);
    for (const f of sourceFiles(id)) assert.ok(z["images/" + f.name] || (f.set === "mine" && readmeText.includes("no gold picture")), id + ": нет images/" + f.name);
    for (const f of sourceFiles(id).filter((x) => x.set === "light")) assert.ok(z["images/" + f.name], id + ": нет обычной " + f.name);
    const rig = JSON.parse(dec.decode(z["rig.json"]));
    assert.ok(rig.art[id], id + ": нет art в rig.json");
    assert.deepEqual(Object.keys(JSON.parse(dec.decode(z["motions.json"]))), SPECIES_MOTIONS[id]);
    const readme = dec.decode(z["README.md"]);
    assert.match(readme, new RegExp(SPECIES[id].name));
    assert.match(readme, /How the figure is put together/);
    assert.match(readme, /How to change it and hand it back/);
    for (const m of SPECIES_MOTIONS[id]) assert.match(readme, new RegExp(MOTIONS[m].name));
    const man = JSON.parse(dec.decode(z["manifest.json"]));
    for (const f of man.files) assert.equal(crc32(z[f.name]).toString(16).padStart(8, "0"), f.crc32, f.name);
  }
});

test("акула: в rig.json есть шарниры рулей и винт", async () => {
  const z = readZip((await buildSource("mech-shark", env())).bytes);
  const rig = JSON.parse(dec.decode(z["rig.json"]));
  assert.ok(rig.mechRig.shark.pivots.dorsal && rig.mechRig.shark.prop.d);
});

test("README подставляет опубликованные значения и размеры картинок", () => {
  const values = defaultMotions(); values.tail.angle = 20;
  const t = readmeFor("fish", { values, version: 3, at: "2026-12-17", rig: bayRig(), files: [{ name: "fish.webp", set: "light", bytes: 4800, dims: { w: 168, h: 54 } }] });
  assert.match(t, /v3, published 2026-12-17/);
  assert.match(t, /Angle 20°/);
  assert.match(t, /168×54 px/);
});

test("архив Guardian и вектора: сцена, скрипт, миниатюра, README с событиями", async () => {
  const z = readZip((await buildGuardianSource(env({ times: { EAT_FROM: 3, EAT_TO: 22, EAT_SPEED: 1.9, GLOW_AT: 19.25, SMILE_END: 31.5, ENTER_TIME: 3 }, events: [{ name: "Calm swim", when: "by default", what: "x" }] }))).bytes);
  for (const f of ["README.md", "whale/scene.js", "whale/whale.js", "whale-sm.webp"]) assert.ok(z[f], f);
  assert.match(dec.decode(z["README.md"]), /Calm swim/);
  const v = readZip((await buildVectorSource("whale", env({ get: async () => new TextEncoder().encode("export default {}") }))).bytes);
  assert.ok(v["whale.js"] && v["README.md"]);
});
