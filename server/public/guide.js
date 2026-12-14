/* «How to read the bay»: те же живые фигуры, что в Заливе (bay-fig.js). Правила, которые здесь описаны:
   цвет — вход против рынка (bayVit), скорость — сделки за период, фонтан и нос вниз — 60 % сделок в одну сторону (bay-app.js, whaleDir). */
import { bayFigure } from "/bay-fig.js";

const RATE = 1;
const SCENES = [
  { f: { whale: true, pct: 3.2, entry: 0.4, act: 0.8, dir: { fountain: true, pitch: 0 } }, t: "Glowing, with a fountain", d: "Entered below the market and mostly buying: in profit and adding." },
  { f: { whale: true, pct: 3.2, entry: 0.4, act: 0.8, dir: { pitch: 45 } }, t: "Glowing, nose down", d: "Entered below the market and mostly selling: taking profit." },
  { f: { whale: true, pct: 3.2, entry: 2.6, act: 0.8, dir: { fountain: true, pitch: 0 } }, t: "Dim, with a fountain", d: "Entered above the market and still buying: averaging down." },
  { f: { whale: true, pct: 3.2, entry: 12, act: 0.3 }, t: "Belly up", d: "Entry about 6 times the market price or higher: a deep loss, still holding." },
  { f: { dolphin: true, pct: 0.8, entry: 0.6, act: 0.9, dir: { leap: true } }, t: "Leaping dolphin", d: "A former whale that is buying again." },
  { f: { whale: true, pct: 3.2, entry: 0.8, act: 0 }, t: "Frozen", d: "No trades in the period. Try a longer one before drawing conclusions." },
  { f: { whale: true, pct: 3.2, entry: 0.8, act: 0, gone: true }, ghost: "mv", t: "Faded, with an arrow", d: "Moved its tokens to another wallet. This is not a sale." },
  { f: { mech: "shark", pct: 3.2, entry: null, act: 0.6 }, t: "A machine", d: "Got tokens without buying them, so there is no entry price and no profit or loss." },
];
const WHO = [
  { f: { whale: true, pct: 3.2, entry: 1, act: 0.6 }, t: "Whale", d: "1% of supply or more." },
  { f: { dolphin: true, pct: 0.8, entry: 1, act: 0.6 }, t: "Dolphin", d: "Once a whale, now below 1%." },
  { f: { pct: 0.35, entry: 1, act: 0.6 }, t: "Fish", d: "0.05% to 1% of supply." },
  { f: { mech: "shark", pct: 3.2, entry: null, act: 0.6 }, t: "Shark", d: "Machine holding 1% or more." },
  { f: { mech: "barracuda", pct: 0.6, entry: null, act: 0.6 }, t: "Barracuda", d: "Machine holding 0.05% to 1%." },
  { f: { mech: "drone", pct: 0.35, entry: null, act: 0.6 }, t: "Drone", d: "Small machine holder." },
  { f: { mech: "jelly", pct: 0.6, entry: null, act: 0.6 }, t: "Jellyfish", d: "Where its tokens came from could not be worked out." },
];
const GONE = [
  { f: { whale: true, pct: 3.2, entry: 0.8, act: 0, gone: true }, ghost: "x", t: "Crossed out", d: "Sold almost everything." },
  { f: { whale: true, pct: 3.2, entry: 0.8, act: 0, gone: true }, ghost: "", t: "No mark", d: "A balance remains." },
  { f: { whale: true, pct: 3.2, entry: 0.8, act: 0, gone: true }, ghost: "mv", t: "Arrow", d: "Left by transfer to another wallet." },
];
const CROSS = '<svg class="bay-x" viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="0" x2="10" y2="10"/><line x1="10" y1="0" x2="0" y2="10"/></svg>';

/* назад в тот Залив, откуда пришли: токен, открытый последним (его запоминает site-nav.js); не открывали — остаётся ссылка на карту */
try {
  const key = localStorage.getItem("baleen-last-token");
  const [saved, ...symbol] = (localStorage.getItem("baleen-last-symbol") || "").split(" ");
  if (key && /^[\w-]+$/.test(key)) {
    const back = document.getElementById("back");
    back.href = "/bay/" + key;
    back.textContent = saved === key && symbol.length ? "← Back to the " + symbol.join(" ") + " bay" : "← Back to the bay";
  }
} catch (e) { /* без запоминания */ }

let n = 0;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const figure = (f, tip) => bayFigure({ tip, rate: RATE, index: n++, dir: null, ...f });

function card({ f, ghost, t, d }) {
  const box = el("div", "gd-card gd-item"), stage = el("div", "gd-stage"), fig = figure(f, t);
  if (ghost == null) stage.appendChild(fig);
  else { /* ушедшие за период: бледная неподвижная фигура; крест — продал почти всё, стрелка — ушёл переводом */
    fig.classList.add("lm-bay-ghost", "bay-gone");
    const holder = el("div", "lm-bay-gh");
    holder.appendChild(fig);
    if (ghost === "mv") { const a = el("span", "lm-bay-gh-mv", "→"); a.setAttribute("aria-hidden", "true"); holder.appendChild(a); }
    else if (ghost === "x") holder.insertAdjacentHTML("beforeend", CROSS);
    stage.appendChild(holder);
  }
  box.append(stage, el("b", null, t), el("span", null, d));
  return box;
}

document.getElementById("hero").appendChild(figure({ whale: true, pct: 6, entry: 0.5, act: 0.7, dir: { fountain: true, pitch: 0 } }, "A whale"));
for (const [id, list] of [["scenes", SCENES], ["who", WHO], ["gone", GONE]]) document.getElementById(id).append(...list.map(card));
