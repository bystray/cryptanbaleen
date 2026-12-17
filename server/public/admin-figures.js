/* Атлас фигур в админке: вес картинок по видам (с сервера) и нагрузка на браузер (меряется по живым фигурам), стоимость стилей движений.
   Виды, файлы и движения описаны в figures/registry.js; сами фигуры строит bay-fig.js, поэтому цифры не расходятся с сайтом. */
import { bayFigure, bayCss, setBayMotions, bayRig } from "/bay-fig.js";
import { buildSource, buildVectorSource, saveBytes, figureHash, guardianHash } from "/figures/source.js";
import { FIGURE_VERSIONS, currentVersion } from "/figures/versions.js";
import { SPECIES, MOTIONS, motionBytes } from "/figures/registry.js";
import { VECTOR, BUDGET, checkVector } from "/figures/vector/index.js";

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

/* окружение для архива исходников: файлы с сервера, размеры картинок, опубликованные движения на сегодня */
const sourceEnv = (pub) => ({
  get: async (u) => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(u + ": " + r.status); return new Uint8Array(await r.arrayBuffer()); },
  measure: async (b) => { try { const m = await createImageBitmap(new Blob([b])); const d = { w: m.width, h: m.height }; m.close(); return d; } catch { return null; } },
  values: pub.values, version: pub.version, at: pub.at, rig: bayRig(), css: bayCss(pub.values),
});
const sourceButton = (label, make, msg) => {
  const b = el("button", "", label); b.type = "button";
  b.addEventListener("click", async () => {
    b.disabled = true; const was = b.textContent; b.textContent = "Preparing…";
    try { const z = await make(); saveBytes(z.name, z.bytes); msg(z.name + " downloaded"); } catch (e) { msg("Could not make the archive: " + e.message); }
    b.disabled = false; b.textContent = was;
  });
  return b;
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
    const td1 = el("td"); td1.append(el("b", "", s.name), el("br"), el("span", "tag", ORIGIN[s.origin]), " ", Object.assign(el("span", "tag", "v" + currentVersion(id).v), { title: currentVersion(id).note + " (fingerprint " + currentVersion(id).hash + ")" }), el("br"), sourceButton("Download source", () => buildSource(id, sourceEnv(pub)), (t) => { $("#srcmsg").textContent = t; })); tr.appendChild(td1);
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

  /* векторные персонажи: слот на каждый вид; пока ни одного не нарисовано, слот пустой */
  const vt = $("#vector"), vh = el("tr");
  for (const [t, n] of [["Kind", 0], ["Raster now", 0], ["Raster load", 1], ["Vector", 0], ["Vector load", 1], ["Status", 0]]) vh.appendChild(Object.assign(el("th", "", t), n ? { className: "n" } : {}));
  vt.appendChild(vh);
  const ready = Object.keys(VECTOR).length;
  $("#vecnote").textContent = "Where the new vector characters go, one kind at a time. Budget per figure: up to " + BUDGET.elements + " elements and " + BUDGET.anims + " animations. Drawn so far: " + ready + " of " + Object.keys(SPECIES).length + ". The site still draws the raster figures.";
  for (const [id, s] of Object.entries(SPECIES)) {
    const tr = el("tr"), m = VECTOR[id], bad = m ? checkVector(m) : null;
    tr.appendChild(el("td", "", s.name));
    const r0 = el("td"); r0.appendChild(bayFigure({ ...SAMPLE[id], tip: s.name, entry: 0.5, rate: 1, index: 1, dir: null })); tr.appendChild(r0);
    tr.appendChild(el("td", "n", cost[id].elements + " el · " + cost[id].anims + " anim"));
    const v = el("td", m && !bad ? "" : "muted");
    if (m && !bad) { const st = el("div", "stage"); const f = el("div", "bay-fig"); m.build(f, { w: 120, h: Math.round(120 * m.ratio), mine: false, loss: false, dir: null, act: 0.7 }); st.appendChild(f); v.appendChild(st); }
    else v.textContent = bad ? "Broken: " + bad : "Not drawn yet";
    tr.appendChild(v);
    const vc = el("td", "n", "—");
    let status = bad ? ["Broken", "warn"] : ["Empty", "dim"];
    if (m && !bad) {
      const f = v.querySelector(".bay-fig");
      const c = { elements: f.querySelectorAll("*").length + 1, anims: f.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length };
      vc.textContent = c.elements + " el · " + c.anims + " anim";
      status = c.elements <= BUDGET.elements && c.anims <= BUDGET.anims ? ["Within budget", ""] : ["Over budget", "warn"];
    }
    const sc = el("td", status[1], status[0]);
    if (m && !bad) sc.append(el("br"), sourceButton("Download source", () => buildVectorSource(id, sourceEnv(pub)), (t) => { $("#srcmsg").textContent = t; }));
    tr.appendChild(vc); tr.appendChild(sc);
    vt.appendChild(tr);
  }

  /* версии фигурок: история и сверка файлов на сервере с записью */
  const ft = $("#figver"), vh2 = el("tr");
  for (const t of ["Kind", "Version", "Date", "Fingerprint", "What changed", "Files now"]) vh2.appendChild(el("th", "", t));
  ft.appendChild(vh2);
  const names = { ...Object.fromEntries(Object.entries(SPECIES).map(([id, s]) => [id, s.name])), guardian: "Guardian" };
  const checks = {};
  for (const id of Object.keys(FIGURE_VERSIONS)) {
    const hist = FIGURE_VERSIONS[id].slice().reverse();
    hist.forEach((e, i) => {
      const tr = el("tr");
      tr.append(el("td", "", i === 0 ? names[id] : ""), el("td", "n", "v" + e.v + (i === 0 ? " (current)" : "")), el("td", "", e.date), el("td", "dim", e.hash), el("td", "", e.note));
      const ck = el("td", "dim", i === 0 ? "not checked" : ""); if (i === 0) checks[id] = ck; tr.appendChild(ck);
      ft.appendChild(tr);
    });
  }
  const vget = async (u) => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(u + ": " + r.status); return new Uint8Array(await r.arrayBuffer()); };
  $("#figcheck").addEventListener("click", async () => {
    const b = $("#figcheck"); b.disabled = true; $("#figmsg").textContent = "Checking the files on the server…";
    const env = { get: vget, rig: bayRig() }; let bad = 0;
    for (const id of Object.keys(FIGURE_VERSIONS)) {
      try {
        const h = id === "guardian" ? await guardianHash(env) : await figureHash(id, env), ok = h === currentVersion(id).hash;
        checks[id].textContent = ok ? "match" : "DIFFERENT: " + h; checks[id].className = ok ? "" : "warn"; if (!ok) bad++;
      } catch (e) { checks[id].textContent = "error: " + e.message; checks[id].className = "warn"; bad++; }
    }
    $("#figmsg").textContent = bad ? bad + " kind(s) differ from the recorded version: the files were changed without a new version." : "All files match the recorded versions. Motions are at " + (pub.version ? "v" + pub.version : "v0 (built-in values)") + ".";
    b.disabled = false;
  });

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

  /* редактор движений: правка идёт в cur, сразу видна на живых фигурах (setBayMotions с preview), на сайт попадает только по «Publish» */
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let pub = motions.published, saved = motions.draft, versions = motions.versions ?? [];
  let cur = clone(saved ?? pub.values);
  let busy = false;

  /* предпросмотр: по фигуре на каждое движение, у кита фонтан и удар хвостом по наведению, у дельфина прыжок */
  const PREVIEW = [
    ["Whale", { whale: true, pct: 3, dir: { fountain: true, pitch: 0 }, hint: "Tail slap" }, "fountain, hover: slap"],
    ["Dolphin", { dolphin: true, pct: 0.8, dir: { fountain: false, pitch: -8, leap: true } }, "leaping"],
    ["Fish", { pct: 0.6 }, ""], ["Barracuda", { mech: "barracuda", pct: 0.5 }, ""], ["Drone", { mech: "drone", pct: 0.2 }, ""],
    ["Shark", { mech: "shark", pct: 1.5 }, "mechanical"], ["Jellyfish", { mech: "jelly", pct: 0.5 }, ""],
  ];
  PREVIEW.forEach(([name, p, note], n) => {
    const box = el("div", "pv"), st = el("div", "stage");
    st.appendChild(bayFigure({ ...p, tip: name, entry: 0.5, rate: 1, index: n + 2 }));
    box.append(st, el("div", "", name + (note ? " · " + note : "")));
    $("#strip").appendChild(box);
  });

  const mt = $("#motions"), mh = el("tr");
  for (const [t, n] of [["Motion", 0], ["Who", 0], ["Values", 0], ["Style rules", 1]]) mh.appendChild(el("th", n ? "n" : "", t));
  mt.appendChild(mh);
  const rows = {};   // id → { bytes, ctl: { param: { range, num, row } } }
  const fmt = (v) => String(+Number(v).toFixed(3));
  const setVal = (id, k, v) => {
    const p = MOTIONS[id].params[k];
    const x = Math.min(p.max, Math.max(p.min, Number.isFinite(+v) ? +v : p.def));
    cur[id][k] = Math.round(x / p.step) * p.step > p.max ? p.max : +fmt(Math.round(x / p.step) * p.step);
    sync();
  };
  for (const [id, m] of Object.entries(MOTIONS)) {
    const tr = el("tr"), vals = el("td"), ctl = {};
    for (const [k, p] of Object.entries(m.params)) {
      const row = el("div", "pc"), range = el("input"), num = el("input");
      range.type = "range"; num.type = "number";
      for (const x of [range, num]) { x.min = String(p.min); x.max = String(p.max); x.step = String(p.step); }
      range.setAttribute("aria-label", m.name + ": " + p.label); num.setAttribute("aria-label", m.name + ": " + p.label + " value");
      range.addEventListener("input", () => setVal(id, k, range.value));
      num.addEventListener("change", () => setVal(id, k, num.value));
      row.append(el("span", "l", p.label), range, num, el("span", "dim", p.unit === "×" ? "" : p.unit));
      vals.appendChild(row);
      ctl[k] = { range, num, row };
    }
    const reset = el("button", "", "Default"); reset.type = "button";
    reset.addEventListener("click", () => { cur[id] = clone(motions.defaults[id]); sync(); });
    vals.appendChild(reset);
    const bytes = el("td", "n");
    tr.append(el("td", "", m.name), el("td", "muted", m.who), vals, bytes);
    mt.appendChild(tr);
    rows[id] = { bytes, ctl };
  }

  const stamp = (at) => (at ? new Date(at).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—");
  function sync() {
    setBayMotions(cur, { preview: true });
    const css = bayCss(cur), bytes = motionBytes(css);
    for (const [id, r] of Object.entries(rows)) {
      for (const [k, c] of Object.entries(r.ctl)) {
        c.range.value = String(cur[id][k]); c.num.value = fmt(cur[id][k]);
        c.row.classList.toggle("chg", cur[id][k] !== pub.values[id][k]);
      }
      r.bytes.textContent = NUM.format(bytes[id]) + " B";
    }
    const dirty = !same(cur, saved ?? pub.values), drafted = saved && !same(saved, pub.values);
    $("#state").textContent = dirty ? "Unsaved changes" : drafted ? "Draft saved, not published" : "Same as the site (v" + pub.v + ")";
    $("#motnote").textContent = "Published: v" + pub.v + ". All figure styles together: " + kb(new TextEncoder().encode(css).length) + ". A motion's weight is the size of the style rules that mention it; a rule shared by two motions is counted in both. Changed values are highlighted.";
  }
  function history() {
    const box = $("#hist"); box.textContent = "";
    if (!versions.length) box.appendChild(el("p", "muted", "Nothing published yet: the site uses the built-in values."));
    versions.forEach((x, n) => {
      const r = el("div", "ver");
      r.append(el("b", "", "v" + x.v), el("span", "muted", stamp(x.at)), el("span", "", x.note || "no note"));
      if (n === 0) r.appendChild(el("span", "tag", "on the site"));
      else {
        const b = el("button", "", "Roll back to this"); b.type = "button";
        b.addEventListener("click", () => act(() => post({ action: "rollback", version: x.v }), "Roll back the site to the values of v" + x.v + "? A new version is made, nothing is lost."));
        r.appendChild(b);
      }
      box.appendChild(r);
    });
  }
  const msg = (text, bad) => { const m = $("#edmsg"); m.textContent = text; m.className = bad ? "err" : "muted"; };
  const post = async (body) => {
    const r = await fetch("/api/admin/figures/motions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "The server answered " + r.status);
    return j;
  };
  const take = (v) => { pub = v.published; saved = v.draft; versions = v.versions; };
  /* действие над сервером: подтверждение, блокировка повторного нажатия, ответ — новое состояние */
  async function act(run, ask) {
    if (busy || (ask && !confirm(ask))) return;
    busy = true; msg("Working…");
    for (const b of document.querySelectorAll("#b-save,#b-pub,#b-disc")) b.disabled = true;
    try {
      const v = await run();
      take(v); cur = clone(saved ?? pub.values); sync(); history();
      msg("Done: the site now has v" + pub.v + (saved ? ", draft saved" : "") + ".");
    } catch (e) { msg(e.message, true); }
    busy = false;
    for (const b of document.querySelectorAll("#b-save,#b-pub,#b-disc")) b.disabled = false;
  }
  $("#b-save").addEventListener("click", async () => {
    if (busy) return;
    busy = true; msg("Saving…");
    try { take(await post({ action: "draft", values: cur })); sync(); history(); msg("Draft saved. The site still has v" + pub.v + "."); } catch (e) { msg(e.message, true); }
    busy = false;
  });
  $("#b-pub").addEventListener("click", () => {
    if (same(cur, pub.values)) return msg("Nothing to publish: the values equal the published version.", true);
    act(async () => { await post({ action: "draft", values: cur }); const v = await post({ action: "publish", note: $("#note").value }); $("#note").value = ""; return v; }, "Publish these values to the site as v" + (pub.v + 1) + "? Visitors get them on their next page load.");
  });
  $("#b-disc").addEventListener("click", () => {
    if (same(cur, pub.values) && !saved) return msg("Nothing to discard.");
    act(async () => (saved ? post({ action: "discard" }) : { published: pub, draft: null, versions }), "Discard the changes and the saved draft? The values go back to the published version.");
  });
  addEventListener("beforeunload", (e) => { if (!same(cur, saved ?? pub.values)) { e.preventDefault(); e.returnValue = ""; } });
  sync(); history();
  if (saved) msg("A saved draft is open.");
}
main().catch((e) => { const m = $("#msg"); m.hidden = false; m.className = "err"; m.textContent = e.message; });
