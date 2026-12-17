/* Публичный атлас фигур /figures: виды и правила из figures/registry.js, живая проверка «кто это» и опубликованные значения движений.
   Страницу не показывает никакая ссылка сайта: адрес знает тот, кому его дали. Фигуры строит bay-fig.js, поэтому здесь они такие же, как в заливе. */
import { bayFigure, bayW, bayMechW } from "/bay-fig.js";
import { SPECIES, MOTIONS, FISH_MIN_PCT, classify, isShown, whaleDir, fishDir } from "/figures/registry.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const ORIGIN = { organic: "organic", mechanical: "mechanical", unknown: "unknown" };
/* параметры фигуры каждого вида: как её просит bayFigure */
const ART = {
  whale: { whale: true }, dolphin: { dolphin: true }, fish: {},
  "mech-shark": { mech: "shark" }, "mech-barracuda": { mech: "barracuda" }, "mech-drone": { mech: "drone" }, "mech-jelly": { mech: "jelly" },
};
const SAMPLE_PCT = { whale: 3, dolphin: 0.8, fish: 0.6, "mech-shark": 1.5, "mech-barracuda": 0.5, "mech-drone": 0.2, "mech-jelly": 0.5 };

/* виды */
let n = 0;
for (const [id, s] of Object.entries(SPECIES)) {
  const card = el("div", "gd-card fa-kind"), stage = el("div", "gd-stage");
  stage.appendChild(bayFigure({ ...ART[id], pct: SAMPLE_PCT[id], tip: s.name, entry: id.startsWith("mech") ? null : 0.5, rate: 1, index: n++, dir: null }));
  card.append(stage, el("b", "", s.name), el("span", "fa-tag", ORIGIN[s.origin]), el("p", "", s.rule));
  $("#kinds").appendChild(card);
}

/* «Попробуйте»: переключатели → правило из реестра → живая фигура */
const S = { origin: "organic", entry: "profit", move: "buy" };
const ENTRY = { profit: 0.5, loss: 2, deep: 8 };
const seg = (id, key) => {
  const box = $("#" + id);
  box.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    S[key] = b.dataset.v;
    for (const x of box.querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
    run();
  });
};
seg("origin", "origin"); seg("entry", "entry"); seg("move", "move");

/* пресеты: по кнопке на вид, выставляют все переключатели так, чтобы получился именно он */
const PRESET = {
  whale: { origin: "organic", now: 3, peak: 3 }, dolphin: { origin: "organic", now: 0.6, peak: 2 }, fish: { origin: "organic", now: 0.3, peak: 0.3 },
  "mech-shark": { origin: "mechanical", now: 2, peak: 2 }, "mech-barracuda": { origin: "mechanical", now: 0.5, peak: 0.5 },
  "mech-drone": { origin: "mechanical", now: 0.15, peak: 0.15 }, "mech-jelly": { origin: "unknown", now: 0.5, peak: 0.5 },
};
const pressSeg = (id, v) => { for (const b of $("#" + id).querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === v)); };
for (const [id, s] of Object.entries(SPECIES)) {
  const b = el("button", "", s.name); b.type = "button"; b.dataset.v = id; b.setAttribute("aria-pressed", "false");
  b.addEventListener("click", () => {
    const p = PRESET[id];
    S.origin = p.origin; pressSeg("origin", p.origin);
    $("#now").value = String(p.now); $("#peak").value = String(p.peak); $("#exit").checked = false;
    run();
  });
  $("#preset").appendChild(b);
}
for (const id of ["now", "peak", "exit"]) $("#" + id).addEventListener("input", run);
const pct1 = (v) => (v < 1 ? v.toFixed(2).replace(/0$/, "") : v.toFixed(1)) + " %";

function run() {
  const now = +$("#now").value;
  let peak = +$("#peak").value;
  const gone = S.origin === "mechanical" && $("#exit").checked;
  $("#now").disabled = gone; /* вышедший: остатка нет, размер по пику */
  if (!gone && peak < now) { peak = now; $("#peak").value = String(peak); }
  $("#nowv").textContent = pct1(now); $("#peakv").textContent = pct1(peak);
  const mech = S.origin !== "organic";
  const exited = S.origin === "mechanical" && $("#exit").checked;
  $("#exrow").hidden = S.origin !== "mechanical";
  $("#entrybox").hidden = mech;
  const hasEntry = S.origin === "organic";
  const c = classify({ hasEntry, unknown: S.origin === "unknown", pct: exited ? 0 : now, peakPct: peak, exited });
  const shown = isShown({ hasEntry, pct: exited ? 0 : now, peakPct: peak, exited });
  const hid = $("#hid");
  for (const b of $("#preset").querySelectorAll("button")) b.setAttribute("aria-pressed", "false");
  if (!shown) {
    $("#stage").textContent = ""; $("#name").textContent = "Not drawn"; $("#why").textContent = "";
    hid.hidden = false;
    hid.textContent = exited ? "A wallet with no balance left is drawn only if its peak was at least 1 % and it never bought on the pool." : "Below " + FISH_MIN_PCT + " % of supply a wallet is not drawn: it only counts in the hidden total. (Your own wallets are always drawn.)";
    return;
  }
  hid.hidden = true;
  const species = c.species, sp = SPECIES[species];
  /* направление по сделкам и живость: как в заливе (у механических наклона нет) */
  const e = { buy: { buys: 9, sells: 1 }, sell: { buys: 1, sells: 9 }, move: { buys: 5, sells: 5 }, still: { buys: 0, sells: 0 } }[S.move];
  const dir = mech ? null : species === "whale" ? whaleDir(e) : fishDir(e, species === "dolphin");
  const act = S.move === "still" ? 0 : 0.7;
  const stage = $("#stage"); stage.textContent = "";
  const fig = bayFigure({ ...ART[species], pct: c.size, tip: sp.name, entry: mech ? null : ENTRY[S.entry], rate: 1, index: 3, dir, act, gone: exited, hint: sp.name === "Whale" ? "Tail slap" : undefined });
  stage.appendChild(fig);
  $("#name").textContent = sp.name;
  for (const b of $("#preset").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === species));
  const w = species.startsWith("mech") ? bayMechW(c.size, species.slice(5)) : bayW(c.size, species === "whale");
  const why = $("#why"); why.textContent = "";
  for (const t of [ORIGIN[c.origin] + ": " + sp.rule, "Width in a bay: about " + w + " px (from " + pct1(c.size) + ")"]) why.appendChild(el("li", "", t));
}
run();

/* движения: опубликованные значения */
fetch("/api/figures/motions", { cache: "no-store" }).then((r) => r.json()).then((d) => {
  $("#motnote").textContent = d.version ? "Published version v" + d.version + "." : "Built-in values.";
  const t = $("#motions"), h = el("tr");
  for (const x of ["Motion", "Who", "Values"]) h.appendChild(el("th", "", x));
  t.appendChild(h);
  for (const [id, m] of Object.entries(MOTIONS)) {
    const tr = el("tr");
    tr.append(el("td", "", m.name), el("td", "", m.who), el("td", "", Object.entries(m.params).map(([k, p]) => p.label.replace(/ ×$/, "") + " " + d.values[id][k] + (p.unit === "×" ? "×" : p.unit)).join(" · ")));
    t.appendChild(tr);
  }
}).catch(() => { $("#motnote").textContent = "The values could not be loaded."; });
