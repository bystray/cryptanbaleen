/* Атлас фигур в админке: вес картинок по видам (с сервера) и нагрузка на браузер (меряется по живым фигурам), стоимость стилей движений.
   Виды, файлы и движения описаны в figures/registry.js; сами фигуры строит bay-fig.js, поэтому цифры не расходятся с сайтом. */
import { bayFigure, bayCss } from "/bay-fig.js";
import { SPECIES, MOTIONS, motionBytes } from "/figures/registry.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const kb = (b) => (b == null ? "—" : (b / 1024).toFixed(1) + " KB");
const NUM = new Intl.NumberFormat("en");
const ORIGIN = { organic: "organic", mechanical: "mechanical", unknown: "unknown" };
/* параметры живой фигуры каждого вида и доля эмиссии, при которой она видна целиком */
const SAMPLE = {
  whale: { whale: true, pct: 4 }, dolphin: { dolphin: true, pct: 0.8 }, fish: { pct: 0.6 },
  "mech-shark": { mech: "shark", pct: 2 }, "mech-barracuda": { mech: "barracuda", pct: 0.5 }, "mech-drone": { mech: "drone", pct: 0.2 }, "mech-jelly": { mech: "jelly", pct: 0.5 },
};
const CROWD = { whale: 8, dolphin: 10, fish: 120, "mech-shark": 3, "mech-barracuda": 10, "mech-drone": 40, "mech-jelly": 5 };   // для примера: типичный залив

const get = async (url) => {
  const r = await fetch(url, { cache: "no-store" });
  if (r.status === 401 || r.status === 403) throw new Error("Sign in with an admin wallet to see this page.");
  if (!r.ok) throw new Error("The server answered " + r.status + ".");
  return r.json();
};

async function main() {
  const [weights, motions] = await Promise.all([get("/api/admin/figures/weights"), get("/api/admin/figures/motions")]);
  $("#msg").hidden = true;
  $("#view").hidden = false;

  /* виды: живая фигура, файлы, нагрузка */
  const table = $("#species");
  const head = el("tr");
  for (const [t, n] of [["Figure", 0], ["Kind", 0], ["Rule", 0], ["Files", 1], ["Light", 1], ["Gold (mine)", 1], ["Dark, unused", 1], ["Elements", 1], ["Images", 1], ["Animations", 1]]) head.appendChild(Object.assign(el("th", n ? "n" : "", t)));
  table.appendChild(head);
  const cost = {};
  const stages = {};
  for (const [id, s] of Object.entries(SPECIES)) {
    const w = weights.species[id], tr = el("tr"), stage = el("div", "stage");
    stages[id] = stage;
    const td0 = el("td"); td0.appendChild(stage); tr.appendChild(td0);
    const td1 = el("td"); td1.append(el("b", "", s.name), el("br"), el("span", "tag", ORIGIN[s.origin])); tr.appendChild(td1);
    tr.appendChild(el("td", "muted", s.rule));
    const set = (k) => w.sets[k];
    tr.appendChild(el("td", "n", String(w.sets.light?.files ?? 0) + "/" + w.files));
    tr.appendChild(el("td", "n", kb(set("light")?.bytes)));
    tr.appendChild(el("td", "n", kb(set("mine")?.bytes)));
    tr.appendChild(el("td", "n dim", kb((set("dark")?.bytes ?? 0) + (set("mineDark")?.bytes ?? 0) || null)));
    for (const k of ["elements", "images", "anims"]) { const c = el("td", "n", "…"); c.dataset.k = k; c.dataset.id = id; tr.appendChild(c); }
    table.appendChild(tr);
  }
  const sum = (f) => Object.keys(SPECIES).reduce((n, id) => n + (f(id) ?? 0), 0);
  const tot = el("tr", "tot");
  tot.appendChild(el("td", "", "All kinds")); tot.appendChild(el("td")); tot.appendChild(el("td", "muted", weights.total.files + " files in the folder"));
  tot.appendChild(el("td", "n", String(sum((id) => weights.species[id].sets.light?.files))));
  tot.appendChild(el("td", "n", kb(sum((id) => weights.species[id].sets.light?.bytes))));
  tot.appendChild(el("td", "n", kb(sum((id) => weights.species[id].sets.mine?.bytes))));
  tot.appendChild(el("td", "n dim", kb(sum((id) => (weights.species[id].sets.dark?.bytes ?? 0) + (weights.species[id].sets.mineDark?.bytes ?? 0)))));
  for (let i = 0; i < 3; i++) tot.appendChild(el("td"));
  table.appendChild(tot);
  if (weights.other.length) {
    const t = el("tr"); const td = el("td", "warn", "Not part of any kind: " + weights.other.map((o) => o.name + " (" + kb(o.bytes) + ")").join(", ")); td.colSpan = 10; t.appendChild(td); table.appendChild(t);
  }

  /* живые фигуры: после первого кадра считаем, что они построили и что у них крутится */
  for (const [id, p] of Object.entries(SAMPLE)) {
    const f = bayFigure({ ...p, tip: SPECIES[id].name, entry: 0.5, rate: 1, index: 1, dir: null });
    stages[id].appendChild(f);
  }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const [id, stage] of Object.entries(stages)) {
    const f = stage.querySelector(".bay-fig");
    cost[id] = { elements: f.querySelectorAll("*").length + 1, images: f.querySelectorAll("img").length, anims: f.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length };
    for (const k of ["elements", "images", "anims"]) table.querySelector(`td[data-k="${k}"][data-id="${id}"]`).textContent = String(cost[id][k]);
  }

  /* залив из N фигур */
  const calc = $("#calc"), inputs = {};
  for (const [id, n] of Object.entries(CROWD)) {
    const lab = el("label", "", SPECIES[id].name), inp = el("input");
    inp.type = "number"; inp.min = "0"; inp.max = "5000"; inp.value = String(n); inp.setAttribute("aria-label", SPECIES[id].name + " count");
    lab.appendChild(inp); calc.appendChild(lab); inputs[id] = inp;
  }
  const recalc = () => {
    const n = (id) => Math.max(0, Math.min(5000, Math.round(Number(inputs[id].value) || 0)));
    const mine = (k) => Object.keys(SPECIES).reduce((a, id) => a + n(id) * cost[id][k], 0);
    const kinds = Object.keys(SPECIES).filter((id) => n(id) > 0);
    const files = kinds.reduce((a, id) => a + (weights.species[id].sets.light?.bytes ?? 0), 0);
    const box = $("#total"); box.textContent = "";
    for (const [label, v] of [["Figures", Object.keys(SPECIES).reduce((a, id) => a + n(id), 0)], ["DOM elements", mine("elements")], ["Images", mine("images")], ["Running animations", mine("anims")]]) {
      const d = el("div"); d.append(el("b", "", NUM.format(v)), el("span", "muted", label)); box.appendChild(d);
    }
    const d = el("div"); d.append(el("b", "", kb(files)), el("span", "muted", "light files downloaded once")); box.appendChild(d);
  };
  for (const i of Object.values(inputs)) i.addEventListener("input", recalc);
  recalc();

  /* движения: опубликованные значения и вес стилей */
  const css = bayCss(motions.published.values), bytes = motionBytes(css);
  $("#motnote").textContent = "Published version v" + motions.published.v + (motions.draft ? " (there is an unpublished draft)" : "") + ". All figure styles together: " + kb(new TextEncoder().encode(css).length) + ". A motion's weight is the size of the style rules that mention it; a rule shared by two motions is counted in both.";
  const mt = $("#motions"), mh = el("tr");
  for (const [t, n] of [["Motion", 0], ["Who", 0], ["Published values", 0], ["Style rules", 1]]) mh.appendChild(el("th", n ? "n" : "", t));
  mt.appendChild(mh);
  for (const [id, m] of Object.entries(MOTIONS)) {
    const tr = el("tr"), v = motions.published.values[id];
    tr.appendChild(el("td", "", m.name)); tr.appendChild(el("td", "muted", m.who));
    tr.appendChild(el("td", "", Object.entries(m.params).map(([k, p]) => p.label.replace(/ ×$/, "") + " " + v[k] + (p.unit === "×" ? "×" : p.unit)).join(" · ")));
    tr.appendChild(el("td", "n", NUM.format(bytes[id]) + " B"));
    mt.appendChild(tr);
  }
}
main().catch((e) => { const m = $("#msg"); m.hidden = false; m.className = "err"; m.textContent = e.message; });
