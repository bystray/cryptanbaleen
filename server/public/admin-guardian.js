/* Страница-референс /admin/figures/guardian: кит Guardian (шапка карты) со своими событиями, растр и вектор, стиль и правила для файлов фигур залива.
   Кадры берёт у whale/scene.js тем же способом, что кит в шапке (whale/whale.js); сам Guardian в залив не входит. */
import { MOTIONS, SPECIES } from "/figures/registry.js";
import { BUDGET } from "/figures/vector/index.js";
import { buildGuardianSource, saveBytes } from "/figures/source.js";
import { currentVersion } from "/figures/versions.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const kb = (b) => (b / 1024).toFixed(1) + " KB";
const get = async (url) => {
  const r = await fetch(url, { cache: "no-store" });
  if (r.status === 401 || r.status === 403) throw new Error("Sign in with an admin wallet to see this page.");
  if (!r.ok) throw new Error("The server answered " + r.status + ".");
  return r.json();
};
const size = async (url) => (await (await fetch(url, { cache: "no-store" })).arrayBuffer()).byteLength;
const table = (t, head, rows) => {
  const h = el("tr"); for (const x of head) h.appendChild(el("th", "", x)); t.appendChild(h);
  for (const r of rows) { const tr = el("tr"); for (const c of r) tr.appendChild(el("td", "", c)); t.appendChild(tr); }
};

async function main() {
  await get("/api/admin/figures/motions");   // вход админа, как у соседних страниц
  const [{ calm, baseFrame, smile }, W] = await Promise.all([import("/whale/scene.js"), import("/whale/whale.js")]);
  const { VIEW, EAT_FROM, EAT_TO, EAT_SPEED, GLOW_AT, SMILE_END, ENTER_TIME, effect } = W;
  $("#msg").hidden = true; $("#view").hidden = false;

  /* ── события Guardian: диапазон «позиции» и кадр ── */
  const fit = (m) => m.replace('viewBox="-18 -1 782 503.96"', 'viewBox="' + VIEW + '"').replace('width="1440" height="928"', 'width="716" height="424"');
  const EVENTS = {
    calm: { name: "Calm swim", from: 0, to: 24, loop: true, rate: 1, note: "Closed mouth, the body swings; 24 seconds, then it repeats. This is the default state of the header.",
      draw: (t, body) => fit(calm(body)) },
    eat: { name: "Eat", from: EAT_FROM, to: EAT_TO, rate: EAT_SPEED, note: "Scene seconds " + EAT_FROM + "–" + EAT_TO + " at ×" + EAT_SPEED + ": the mouth opens and the plankton lands on the baleen. On the map the dots that fly in are a separate canvas, not drawn here.",
      draw: (t, body) => fit(baseFrame(t, true, true, body)) },
    smile: { name: "Smile", from: GLOW_AT, to: SMILE_END, rate: 1, note: "After 5–8 meals: the smile, then the body melts to glowing lines and the scene ends as the Baleen.fit sign. Scene seconds " + GLOW_AT + "–" + SMILE_END + ".",
      draw: (t, body, g) => fit(smile(t, true, true, 1, body, true)), fx: (t) => (t - 20.75) / 3, fade: (t) => Math.min(1, Math.max(0, (SMILE_END - t) / 0.7)) },
    back: { name: "Return", from: 0, to: ENTER_TIME, rate: 1, note: "After the smile he comes back: the body appears from the glowing lines in " + ENTER_TIME + " seconds, then calm swim.",
      draw: (t, body) => fit(calm(body)).replace("</defs>", '</defs><g class="fx">').replace("</svg>", "</g></svg>"), fx: (t) => 1 - t / ENTER_TIME },
  };
  const stage = $("#gstage"), pos = $("#pos"), posv = $("#posv");
  let ev = "calm", t = 0, body = 0, playing = true, speed = 1, last = null;
  const evBox = $("#events");
  for (const [id, e] of Object.entries(EVENTS)) {
    const b = el("button", "", e.name); b.type = "button"; b.dataset.v = id; b.setAttribute("aria-pressed", String(id === ev));
    b.addEventListener("click", () => { ev = id; t = EVENTS[id].from; for (const x of evBox.children) x.setAttribute("aria-pressed", String(x === b)); $("#evnote").textContent = EVENTS[id].note; render(); });
    evBox.appendChild(b);
  }
  $("#evnote").textContent = EVENTS.calm.note;
  function render() {
    const e = EVENTS[ev];
    stage.innerHTML = e.draw(t, body);
    const g = stage.querySelector("g.fx");
    if (e.fx && g) effect(g, e.fx(t));
    stage.firstElementChild.style.opacity = e.fade ? e.fade(t) : 1;
    pos.min = String(e.from); pos.max = String(e.to); pos.value = String(t);
    posv.textContent = t.toFixed(1) + " s";
  }
  pos.addEventListener("input", () => { playing = false; setPlay(); t = +pos.value; render(); });
  const setPlay = () => { const b = $("#play"); b.textContent = playing ? "Pause" : "Play"; b.setAttribute("aria-pressed", String(playing)); };
  $("#play").addEventListener("click", () => { playing = !playing; setPlay(); });
  $("#speed").addEventListener("change", (e) => { speed = +e.target.value; });
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  if (still.matches) { playing = false; setPlay(); }
  const STEP = 1000 / 24;
  function tick(now) {
    requestAnimationFrame(tick);
    if (last === null) { last = now; return; }
    if (now - last < STEP - 1) return;
    const dt = Math.min(0.2, (now - last) / 1000) * speed; last = now;
    if (!playing || document.hidden) return;
    const e = EVENTS[ev];
    body = (body + dt) % 24;
    t += dt * e.rate;
    if (t >= e.to) t = e.loop ? e.from + (t - e.to) : e.from;
    render();
  }
  render(); setPlay(); requestAnimationFrame(tick);

  $("#gver").textContent = "Version v" + currentVersion("guardian").v + " · " + currentVersion("guardian").note;

  /* ── архив исходников ── */
  const EVENTS_TEXT = [
    { name: "Calm swim", when: "by default", what: "The body swings, the mouth is closed; a 24 s loop." },
    { name: "Eat", when: "a swarm of plankton is near, or 42 s have passed, with enough plankton", what: "The mouth opens and the plankton goes in." },
    { name: "Smile", when: "after 5–8 meals", what: "The smile, the body melts to lines, the Baleen.fit sign." },
    { name: "Return", when: "when enough plankton has arrived", what: "The body appears again." },
    { name: "Still", when: "reduced motion, hidden tab, off screen", what: "One still whale, no plankton." },
  ];
  const fetchBytes = async (u) => new Uint8Array(await (await fetch(u, { cache: "no-store" })).arrayBuffer());
  const measure = async (b) => { try { const m = await createImageBitmap(new Blob([b])); const d = { w: m.width, h: m.height }; m.close(); return d; } catch { return null; } };
  for (const dl of document.querySelectorAll("[data-part]")) dl.addEventListener("click", async () => {
    const all = document.querySelectorAll("[data-part]"), was = dl.textContent;
    for (const x of all) x.disabled = true; dl.textContent = "Preparing…";
    try {
      const z = await buildGuardianSource({ get: fetchBytes, measure, times: { EAT_FROM, EAT_TO, EAT_SPEED, GLOW_AT, SMILE_END, ENTER_TIME }, events: EVENTS_TEXT }, dl.dataset.part);
      saveBytes(z.name, z.bytes); $("#gdlmsg").textContent = z.name + " downloaded";
    } catch (e) { $("#gdlmsg").textContent = "Could not make the archive: " + e.message; }
    for (const x of all) x.disabled = false; dl.textContent = was;
  });

  /* ── таблицы событий ── */
  table($("#gev"), ["Event", "Comes when", "What changes"], [
    ["Calm swim", "By default", "The body swings, the mouth is closed. 24 s loop."],
    ["Eat", "A swarm of plankton is near, or 42 s have passed", "The mouth opens, the plankton goes in; scene seconds " + EAT_FROM + "–" + EAT_TO + " at ×" + EAT_SPEED],
    ["Smile", "After 5–8 meals", "The smile, the body melts to lines, the Baleen.fit sign"],
    ["Return", "When enough plankton has arrived", "The body appears again over " + ENTER_TIME + " s"],
    ["Still", "Reduced motion, hidden tab, off screen", "One still whale, no plankton"],
  ]);
  table($("#bev"), ["Event", "Which figure", "What changes"], [
    ["Fountain", "Whale", "Mostly buying: a jet over the blowhole"],
    ["Nose down", "Whale", "Mostly selling: pitch 30–65°"],
    ["Tilt", "Fish, dolphin", "By the lead of sells over buys, up to 25°"],
    ["Leap", "Dolphin", "Mostly buying: an arc above the water"],
    ["Tail slap", "Whale", "On hover: the body tilts around the nose"],
    ["Pace", "All", "From the trades in the period; no trades: stands still"],
    ["Loss, mine", "All", "A pale body for a loss; the gold set of pictures for your wallet"],
  ]);

  /* ── растр и вектор ── */
  const calmSvg = fit(calm(0));
  $("#vbox").innerHTML = calmSvg;
  const probe = el("div"); probe.innerHTML = calmSvg;
  const [sceneB, whaleB, rasterB] = await Promise.all([size("/whale/scene.js"), size("/whale/whale.js"), size("/assets/img/whale-sm.webp")]);
  const elems = probe.querySelectorAll("*").length, paths = probe.querySelectorAll("path").length;
  table($("#gw"), ["", "Files", "Elements", "Animations", "Notes"], [
    ["Raster miniature", kb(rasterB), "1 image", "0", "Not used by the site now"],
    ["Vector (calm frame)", kb(sceneB) + " scene + " + kb(whaleB) + " script", String(elems) + " (" + paths + " paths)", "0 CSS; the JavaScript redraws the whole scene 24 times a second", "A bay figure: up to " + BUDGET.elements + " elements and " + BUDGET.anims + " animations"],
  ]);

  /* ── стиль: цвета и линии сцены ── */
  const count = (re) => { const m = new Map(); for (const x of calmSvg.matchAll(re)) m.set(x[1].toLowerCase(), (m.get(x[1].toLowerCase()) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
  const colors = count(/(?:fill|stroke|stop-color)="(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))"/g).slice(0, 16);
  const widths = count(/stroke-width="([\d.]+)"/g).slice(0, 5);
  for (const [c, n] of colors) { const s = el("span"); const i = el("i"); i.style.background = c; s.append(i, document.createTextNode(c + " · " + n)); $("#colors").appendChild(s); }
  $("#stylenote").textContent = "Colors of the calm frame, by how often they are used (" + colors.length + " most common). Line widths: " + (widths.map(([w, n]) => w + " (" + n + "×)").join(", ") || "none set in attributes") + ".";

  /* ── правила для файлов фигур залива: из реестра ── */
  const rules = [
    "File: figures/vector/<id>.js, one per kind. Ids: " + Object.keys(SPECIES).join(", ") + ". Export ratio (height / width) and build(root, o).",
    "Inline SVG built by build(): no outside images, no fonts, no dark set.",
    "Budget per figure: up to " + BUDGET.elements + " elements and " + BUDGET.anims + " animations. Motion is CSS transform on groups, not frames in JavaScript.",
    "It must read at 30, 70 and 130 px wide: no detail finer than that.",
    "Color only through CSS variables --fig-body, --fig-belly, --fig-accent, --fig-glow. Profit, loss and mine change the variables, not the file.",
    "Moving parts are separate groups with their pivot set, and carry the classes of the motions from the registry so the editor can tune them.",
    "Inputs of build: w, h, mine, loss, dir { fountain, pitch, leap }, act (0 to 1), motions.",
  ];
  for (const r of rules) $("#rules").appendChild(el("li", "", r));
  const mrows = Object.values(MOTIONS).map((m) => [m.name, m.who, Object.values(m.params).map((p) => p.label.replace(/ ×$/, "") + " " + p.min + "–" + p.max + (p.unit === "×" ? "×" : p.unit)).join("; ")]);
  table($("#mot"), ["Motion", "Which part and figure", "What the editor tunes"], mrows);
  $("#copy").addEventListener("click", async () => {
    const text = "Rules for the files of the bay figures\n\n" + rules.map((r) => "- " + r).join("\n") + "\n\nMotions (what a figure must offer):\n" + mrows.map((r) => "- " + r[0] + ": " + r[1] + " (" + r[2] + ")").join("\n");
    try { await navigator.clipboard.writeText(text); $("#copied").textContent = "Copied"; } catch { $("#copied").textContent = "Could not copy: select the text by hand."; }
  });
}
main().catch((e) => { const m = $("#msg"); m.hidden = false; m.className = "err"; m.textContent = e.message; });
