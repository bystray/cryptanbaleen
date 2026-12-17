/**
 * Архив исходников фигуры для админки: картинки, описание сборки, CSS и значения движений на сегодня и README, в котором описано, как это работает.
 * Архив собирает браузер (страница /admin/figures), сервер не участвует. Чистые функции: всё, что нужно, приходит в аргументах, поэтому их проверяют тесты.
 */
import { SPECIES, MOTIONS, FIGURE_FILES, SPECIES_MOTIONS } from "./registry.js";
import { makeZip, crc32 } from "./zip.js";
import { currentVersion, artHash } from "./versions.js";

/** Наборы картинок в архиве: светлый и «мой» (золотой). Тёмный сайт не использует. */
export const SOURCE_SETS = { light: "", mine: "-mine" };
export const IMG_DIR = "/assets/img/bay/";

/** Как фигура собирается на сайте (bay-fig.js): слои, шарниры, что кого двигает. */
const ASSEMBLY = {
  whale: `Three layers in one frame, drawn in this order: back fin (whale-fin-back), body (whale-body), front fin (whale-fin-front). All three pictures have the same canvas, so they line up when stacked.
The body picture is cut into vertical strips (rig.json: art.whale.strips). Each strip swings up and down on a wave (motion "Body wave"); the swing grows from the nose to the tail. The fins ride that wave at their own x position, and each fin also turns around its anchor (art.whale.fins, in % of the frame: x, y) with the motion "Fin flip".
The fountain over the blowhole and the tail slap on hover are not pictures: the jet is drawn by CSS, and the slap tilts the whole body around the nose.`,
  dolphin: `One picture, cut into three parts by CSS: the head (fixed), the middle (swings around the first pivot) and the tail (swings inside the middle around the second pivot). The cuts and the pivots are in rig.json (art.dolphin: head, mid, tail in % of the width, pivot in % of the width).
The dolphin that mostly buys also jumps: an arc above the water (motion "Leap").`,
  fish: `One picture, cut into three parts by CSS: the head (fixed), the middle (swings around the first pivot) and the tail (swings inside the middle around the second pivot). The cuts and the pivots are in rig.json (art.fish: head, mid, tail in % of the width, pivot in % of the width).
A quick lunge forward ("Dart") runs on the whole figure.`,
  "mech-shark": `A hull picture plus four rudders and a propeller, all separate pictures on the same canvas: mech-shark (hull), mech-shark-fintop, mech-shark-finbot, mech-shark-pect, mech-shark-dorsal and mech-prop.
The hull rocks (motion "Hull pitch"). The four rudders turn in steps, each around its own pivot (rig.json: mechRig.shark.pivots, in % of the picture). The propeller is a separate round picture placed by mechRig.shark.prop (cx, cy and diameter d, in %), spinning, with two fading copies behind it as a motion blur. A trail of bubbles is drawn behind it by CSS.`,
  "mech-barracuda": `One picture, cut into three parts by CSS: the head (fixed), the middle (swings around the first pivot) and the tail (swings inside the middle around the second pivot). The cuts and the pivots are in rig.json (art["mech-barracuda"]). The width on the site is the usual width times mechScale.barracuda.`,
  "mech-drone": `One picture, cut into three parts by CSS: the head (fixed), the middle (swings around the first pivot) and the tail (swings inside the middle around the second pivot). The cuts and the pivots are in rig.json (art["mech-drone"]). The width on the site is the usual width times mechScale.drone.`,
  "mech-jelly": `One picture without parts. The whole figure bobs and pulses: a squeeze of the shape (motion "Jellyfish pulse"). Its width is limited to 26–66 px whatever the share.`,
};

const fmt = (n) => (Number.isInteger(n) ? String(n) : String(+n.toFixed(2)));
const kb = (b) => (b / 1024).toFixed(1) + " KB";
const sizesText = (dims) => (dims ? dims.w + "×" + dims.h + " px" : "size unknown");

/** Список файлов вида: [{ name, url, set }] — имена как на диске, по наборам SOURCE_SETS. */
export const sourceFiles = (id) => Object.entries(SOURCE_SETS).flatMap(([set, sfx]) => FIGURE_FILES[id].map((f) => ({ name: f + sfx + ".webp", url: IMG_DIR + f + sfx + ".webp", set })));

/** README для фигуры. ctx: { values (опубликованные движения), version, at, rig, files: [{name, set, bytes, dims}] } */
export function readmeFor(id, ctx) {
  const s = SPECIES[id], motions = SPECIES_MOTIONS[id].map((m) => [m, MOTIONS[m]]);
  const ratio = ctx.rig.art[id]?.ratio ?? ctx.rig.art[id]?.light?.ratio;
  const L = [];
  L.push(`# ${s.name}: source of a bay figure`, "");
  L.push(`Kind: ${id} (${s.origin}). Rule: ${s.rule}.`);
  L.push(`Taken from the live site.`);
  L.push(`Figure version: v${ctx.art?.v ?? "?"} (files fingerprint ${ctx.art?.hash ?? "unknown"}). Motions version: ${ctx.version ? "v" + ctx.version : "0 (built-in values)"}${ctx.at ? ", published " + ctx.at : ""}.`);
  if (ctx.art && !ctx.art.matches) L.push(`WARNING: the files on the site do not match the recorded fingerprint of v${ctx.art.v}. Someone changed them without raising the version.`);
  L.push("");
  L.push("## What is in this folder", "");
  L.push("- images/  the pictures of the figure, two sets: the plain one and the gold one for your own wallet (names end with -mine). A dark set is not needed: the site has no dark figures.");
  L.push("- rig.json  how the pictures are assembled: frame ratio, cuts, pivots, anchors, scales.");
  L.push("- motions.json  the published values of this figure's motions (the ones you tune in /admin/figures).");
  L.push("- bay-figures.css  the whole CSS of the figures with those values. It is a snapshot to read: the site builds its CSS from the registry, not from this file.");
  L.push("- manifest.json  the list of files with checksums, so that changes can be found when the folder comes back.", "");
  L.push("## The pictures", "");
  for (const f of ctx.files) L.push(`- images/${f.name}: ${sizesText(f.dims)}, ${kb(f.bytes)}`);
  if (ctx.missing?.length) L.push("", "This kind has no gold picture (" + ctx.missing.join(", ") + "): the site draws the plain picture for every wallet.");
  if (ratio) L.push("", `Height / width of the frame: ${fmt(ratio)}. Keep it, or the pivots and cuts will not match.`);
  L.push("", "## How the figure is put together on the site", "", ASSEMBLY[id], "");
  L.push("## How it moves", "");
  L.push("Each motion has a speed (a multiplier: 2 makes the period twice shorter) and its own amplitude or angle. Values on the site now:", "");
  for (const [m, d] of motions) {
    const cur = ctx.values?.[m] ?? {};
    const params = Object.entries(d.params).map(([k, p]) => `${p.label.replace(/ ×$/, "")} ${fmt(cur[k] ?? p.def)}${p.unit === "×" ? "×" : p.unit} (allowed ${fmt(p.min)}–${fmt(p.max)}, default ${fmt(p.def)})`).join("; ");
    L.push(`- ${d.name}: ${d.who}. ${params}.`);
  }
  L.push("", "Besides these, the whole figure reacts to the wallet: a fountain or a nose-down tilt by the lead of buys or sells, a pace by the number of trades, a pale body for a loss and the gold set of pictures for your own wallet. That logic lives in bay-fig.js and is the same for all pictures.", "");
  L.push("## The keys of rig.json", "");
  L.push("- ratio: height / width of the frame.  strips: how many vertical strips the whale body is cut into.  amp: the swing of the tail as a share of the figure's width, at amplitude 1×.");
  L.push("- fins.front / fins.back: the anchor of the fin in % of the frame, [x, y]; the fin turns around it.");
  L.push("- head, mid, tail, pivot (fish-like kinds): head is where the fixed front part starts (% of the width); mid is the cut of the middle part, [from the right, from the left] in %; tail is the cut of the tail in %; pivot is [middle's pivot, tail's pivot] in % of the width.");
  L.push("- mechRig.shark: pivots of the four rudders in % of the picture, and prop: centre (cx, cy) and diameter (d) of the propeller in %.");
  L.push("- mechScale, widthPerRootPct, whaleWidthFix: how wide the figure is on the site: width = widthPerRootPct × √(share of supply, %), times the scale of the kind.", "");
  L.push("## Versions", "");
  L.push("- The figure version (the pictures and rig.json) and the motions version are separate numbers. Both are in manifest.json.");
  L.push("- The fingerprint is a short checksum of the pictures and rig.json: if it differs from the one recorded for the version, the files were changed.");
  L.push("- Keep manifest.json as it is when you hand the folder back: it says which version you started from. If the site has moved on to a newer version meanwhile, the changes are merged by hand.");
  L.push("- Every installed change raises the figure version by one and gets a line in the history on /admin/figures.", "");
  L.push("## Where it lives in the code", "");
  L.push("- Pictures: server/public/assets/img/bay/");
  L.push("- Assembly (rig.json comes from here): server/public/bay-fig.js, BAY_ART and MECH_RIG");
  L.push("- Motions, their limits and the CSS they produce: server/public/figures/registry.js (MOTIONS, motionParts)");
  L.push("- Published values: set in /admin/figures, stored in data/figure-motions.json on the server", "");
  L.push("## How to change it and hand it back", "");
  L.push("- Pictures: change them, but keep the file names, the webp format and the canvas size of each picture, so that the cuts and pivots still fit. If a pivot or a cut has to move, write the new numbers in rig.json.");
  L.push("- Motions: change the numbers in motions.json inside the allowed range, or describe the change in words. Adding a new kind of motion means a change in the code: describe what it should look like.");
  L.push("- Do not rename the kind or the files. If you need a part to be added or removed, say so in a note.");
  L.push("- Hand back the whole folder (or the zip) with a short note of what you changed. It is then installed, the CSS is compared with the old one, the tests are run, and it goes live only after approval.");
  return L.join("\n") + "\n";
}

/** Содержимое rig.json вида: из него считается и отпечаток. */
const rigFor = (id, env) => ({ kind: id, art: { [id]: env.rig.art[id] }, ...(id === "mech-shark" ? { mechRig: env.rig.mechRig } : {}), mechScale: env.rig.mechScale, widthPerRootPct: env.rig.widthPerRootPct, whaleWidthFix: env.rig.whaleWidthFix });

/** Собрать архив фигуры. env: { get(url) → Uint8Array, measure(bytes) → {w,h}|null, values, version, at, rig, css, now } → { name, bytes } */
export async function buildSource(id, env) {
  const files = [], missing = [];
  for (const f of sourceFiles(id)) {
    let data;
    try { data = await env.get(f.url); } catch (e) { if (f.set === "mine") { missing.push(f.name); continue; } throw e; }   // у некоторых видов (медуза) золотой картинки нет: сайт берёт обычную
    files.push({ ...f, bytes: data.length, data, dims: env.measure ? await env.measure(data) : null });
  }
  const motions = Object.fromEntries(SPECIES_MOTIONS[id].map((m) => [m, env.values?.[m] ?? {}]));
  const rigObj = rigFor(id, env);
  const rigText = JSON.stringify(rigObj, null, 2) + "\n";
  const hash = await artHash([...files.map((f) => ({ name: "images/" + f.name, data: f.data })), { name: "rig.json", data: rigText }]);
  const ver = currentVersion(id), art = { v: ver?.v ?? null, hash, matches: ver?.hash === hash, note: ver?.note ?? "" };
  const readme = readmeFor(id, { ...env, files, missing, art });
  const out = [
    { name: "README.md", data: readme },
    { name: "rig.json", data: rigText },
    { name: "motions.json", data: JSON.stringify(motions, null, 2) + "\n" },
    { name: "bay-figures.css", data: env.css },
    ...files.map((f) => ({ name: "images/" + f.name, data: f.data })),
  ];
  const manifest = { kind: id, format: 1, figureVersion: art.v, fingerprint: art.hash, fingerprintMatchesRecord: art.matches, motionsVersion: env.version ?? 0, made: (env.now ?? new Date()).toISOString(), files: [] };
  for (const f of out) { const d = typeof f.data === "string" ? new TextEncoder().encode(f.data) : f.data; manifest.files.push({ name: f.name, bytes: d.length, crc32: crc32(d).toString(16).padStart(8, "0") }); }
  out.push({ name: "manifest.json", data: JSON.stringify(manifest, null, 2) + "\n" });
  return { name: "baleen-figure-" + id + "-v" + (art.v ?? "x") + ".zip", bytes: makeZip(out, env.now ?? new Date()), art };
}

/** Отпечаток картинок и rig.json вида по тем же правилам, что у архива: для скрипта повышения версии и теста. env — как у buildSource. */
export async function figureHash(id, env) {
  const parts = [];
  for (const f of sourceFiles(id)) { try { parts.push({ name: "images/" + f.name, data: await env.get(f.url) }); } catch (e) { if (f.set !== "mine") throw e; } }
  const rig = rigFor(id, env);
  parts.push({ name: "rig.json", data: JSON.stringify(rig, null, 2) + "\n" });
  return artHash(parts);
}
/** Отпечаток Guardian: сцена, скрипт шапки и миниатюра. */
export async function guardianHash(env) {
  const [scene, whale, sm] = await Promise.all([env.get("/whale/scene.js"), env.get("/whale/whale.js"), env.get("/assets/img/whale-sm.webp")]);
  return artHash([{ name: "whale/scene.js", data: scene }, { name: "whale/whale.js", data: whale }, { name: "whale-sm.webp", data: sm }]);
}

/** Архив готового векторного персонажа: его модуль и README с контрактом. */
export async function buildVectorSource(id, env) {
  const data = await env.get("/figures/vector/" + id + ".js");
  const readme = [`# ${SPECIES[id].name}: vector character`, "",
    "- " + id + ".js  the module of the character: it exports ratio (height / width) and build(root, o).",
    "- The contract, the budget and the rules for the files are on /admin/figures/guardian (\"Rules for the files of the bay figures\").",
    "- Motions are CSS on the groups of the figure, tuned from the editor in /admin/figures; colors only through the variables --fig-body, --fig-belly, --fig-accent, --fig-glow.",
    "- Hand back the changed module with a short note. It is installed, checked against the budget and the tests, and goes live after approval.", ""].join("\n");
  return { name: "baleen-vector-" + id + ".zip", bytes: makeZip([{ name: "README.md", data: readme }, { name: id + ".js", data }], env.now ?? new Date()) };
}

/** Архив Guardian: сцена, скрипт шапки, растровая миниатюра и README о его событиях. ev: [{name, when, what}] */
export async function buildGuardianSource(env, part = "all") {
  const [scene, whale, sm] = await Promise.all([env.get("/whale/scene.js"), env.get("/whale/whale.js"), env.get("/assets/img/whale-sm.webp")]);
  const T = env.times;
  const hash = await guardianHash({ get: async (u) => ({ "/whale/scene.js": scene, "/whale/whale.js": whale, "/assets/img/whale-sm.webp": sm })[u] });
  const ver = currentVersion("guardian"), matches = ver?.hash === hash;
  const vec = part !== "raster", ras = part !== "vector";
  const dims = ras && env.measure ? await env.measure(sm) : null;
  const L = [`# Guardian: ${{ all: "source of the king of whales", vector: "the vector scene (source)", raster: "the raster miniature (source)" }[part]}`, "",
    "Guardian is the hero of the map header. He is not a kind of the bay and has no rule.", "",
    `Version: v${ver?.v ?? "?"} (files fingerprint ${hash}).${matches ? "" : " WARNING: the files on the site do not match the recorded fingerprint of this version."}`,
    "The version covers scene.js, whale.js and the miniature together, even when only a part of them is in this folder. Keep manifest.json as it is when you hand the folder back: it says which version you started from. Every installed change raises the version by one.", "",
    "## What is in this folder", ""];
  if (vec) L.push("- whale/scene.js  the vector scene as functions that return an SVG string: calm(body), baseFrame(t, filter, water, body) for eating and smile(t, plates, water, zoom, pose, own) for the smile. Time is in seconds of the scene.",
    "- whale/whale.js  the script of the header: plankton on a canvas over the scene, the state machine (calm, gather, eat, smile, gone, appear) and the melting effect.");
  if (ras) L.push(`- whale-sm.webp  the raster miniature (${sizesText(dims)}, ${kb(sm.length)}) that the live whale replaced on the map. The site does not use it now.`);
  L.push("");
  if (vec) L.push("## How it works", "",
    "Nothing is animated with CSS. Twenty-four times a second the script asks the scene for a new SVG string and puts it into the page; the plankton is drawn on a separate canvas. So the motion is changed in the scene's functions (scene.js), not with numbers in an editor.", "",
    "## Events", "", ...env.events.map((e) => `- ${e.name}: ${e.when}. ${e.what}`), "",
    "Times in whale.js: eat plays the scene from second " + T.EAT_FROM + " to " + T.EAT_TO + " at ×" + T.EAT_SPEED + "; smile from " + T.GLOW_AT + " to " + T.SMILE_END + "; the return takes " + T.ENTER_TIME + " seconds.", "");
  if (ras) L.push("## The raster miniature", "", "One still picture of the whale: no parts, no motion, nothing is built from it. It is kept as a reference for the look and for the places where a small still image is needed.", "");
  L.push("## How to change it and hand it back", "");
  if (vec) L.push("- Vector: change the files and keep the exported names (calm, baseFrame, smile in scene.js; the exported times and effect in whale.js).",
    "- The scene is large (hundreds of paths) on purpose: it is a hero. A figure for the bay has a budget of a few elements, see /admin/figures/guardian.");
  if (ras) L.push("- Raster: keep the file name and the webp format; say in a note if the size changes.");
  L.push("- Hand back the folder with a short note. It is installed, the header is checked on the map and on this page, and it goes live only after approval.", "");
  const files = [...(vec ? [["whale/scene.js", scene], ["whale/whale.js", whale]] : []), ...(ras ? [["whale-sm.webp", sm]] : [])];
  const manifest = { kind: "guardian", part, format: 1, figureVersion: ver?.v ?? null, fingerprint: hash, fingerprintMatchesRecord: matches, made: (env.now ?? new Date()).toISOString(), files: files.map(([name, d]) => ({ name, bytes: d.length, crc32: crc32(d).toString(16).padStart(8, "0") })) };
  const label = part === "all" ? "source" : part;
  return { name: "baleen-guardian-" + label + "-v" + (ver?.v ?? "x") + ".zip", bytes: makeZip([{ name: "README.md", data: L.join("\n") }, { name: "manifest.json", data: JSON.stringify(manifest, null, 2) + "\n" }, ...files.map(([name, data]) => ({ name, data }))], env.now ?? new Date()) };
}

/** Скачать байты файлом (браузер). */
export function saveBytes(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
