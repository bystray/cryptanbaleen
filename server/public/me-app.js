/* Адрес страницы Залива со своими кошельками. Боевая me.html ведёт на bay.html?t=ключ; новая (sea-me.html) задаёт window.ME_ROUTE. */
const ME = window.ME_ROUTE || { bay: (key) => "/bay.html?t=" + encodeURIComponent(key) + "&mine=1" };
import { loadMine, saveMine, parseLines, chainOf, MAX_WALLETS, getViewAs, setViewAs } from "/my-wallets.js";
import { loadLabels, viewAsPeople } from "/labels.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const nf = (d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const fmtTok = (v) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
const fmtCap = (v) => { const a = Math.abs(v), s = v < 0 ? "−" : ""; for (const [b, w] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (a >= b) return s + "$" + nf(2).format(a / b) + " " + w; return s + "$" + Math.round(a); };
const fmtMoney = (v) => (v < 0 ? "−" : "+") + "$" + (Math.abs(v) >= 1000 ? nf(0).format(Math.abs(v)) : nf(2).format(Math.abs(v)));
const pct = (v) => (v >= 0.01 ? nf(2).format(v) : v > 0 ? "<0,01" : "0") + " %";
const CHAIN = { robinhood: "evm", elysium: "evm", solana: "solana" };

let M = { wallets: [], where: "local", address: null }, tokens = null;
const say = (cls, t) => { const m = $("#msg"); m.className = "msg " + cls; m.textContent = t; };

/** Панель «View as»: выбор человека из ваших меток. Страницы сайта после выбора показывают рынок его кошельками. */
async function paintViewAs() {
  let box = $("#viewas");
  if (!box) {
    box = el("section", "panel"); box.id = "viewas";
    $("main").prepend(box);
  }
  const data = await loadLabels(), people = viewAsPeople(data), va = getViewAs();
  box.replaceChildren(el("h2", null, "View as"));
  if (!data.signedIn) { box.append(el("p", "mute small", "Sign in with a wallet to see the market through the wallets of people you've labeled.")); return; }
  if (!people.length) { box.append(el("p", "mute small", "No labeled wallets yet. Label a wallet in the Bay, and you can view the market as its owner here.")); return; }
  box.append(el("p", "mute small", "Pick a person from your labels: every page then highlights and adds up their wallets instead of yours. Your own list stays as it is."));
  const sel = el("select");
  sel.setAttribute("aria-label", "View as");
  sel.append(new Option("Me", ""));
  for (const p of people) sel.append(new Option(p.title, p.title));
  sel.value = va && people.some((p) => p.title === va.title) ? va.title : "";
  sel.onchange = () => { const p = people.find((x) => x.title === sel.value); setViewAs(p ? { title: p.title, name: p.name } : null); start(); };
  box.append(sel);
}

function paintWhere() {
  if (M.where === "viewas") {
    $("#where").textContent = `Read only: ${M.wallets.length}${M.total > M.wallets.length ? " of " + M.total : ""} wallets of ${M.viewAs} from your labels. Your own list is unchanged. Pick "Me" under View as to edit it.`;
    return;
  }
  $("#where").textContent = M.where === "server"
    ? `The list is stored on the server under your sign-in wallet ${short(M.address)} and is visible only to you, on any device.`
    : "The list is stored only in this browser. Sign in with a wallet (button at the top) to see it on any device.";
}

function paintList() {
  const ul = $("#list");
  ul.replaceChildren();
  for (const w of M.wallets) {
    const li = el("li"), a = el("div", "a", w.wallet);
    a.appendChild(el("span", "ch", chainOf(w.wallet) === "evm" ? "EVM" : "Solana"));
    if (M.where === "viewas") { li.style.gridTemplateColumns = "minmax(0,1fr)"; li.append(a); ul.appendChild(li); continue; }
    const inp = el("input");
    inp.value = w.label; inp.placeholder = "label"; inp.maxLength = 40; inp.setAttribute("aria-label", "Label for " + short(w.wallet));
    inp.onchange = () => { w.label = inp.value.trim(); save("Label saved"); };
    const x = el("button", "x", "×");
    x.type = "button"; x.title = "Remove"; x.setAttribute("aria-label", "Remove " + short(w.wallet));
    x.onclick = () => { M.wallets = M.wallets.filter((v) => v !== w); save("Removed " + short(w.wallet)); };
    li.append(a, inp, x);
    ul.appendChild(li);
  }
  if (!M.wallets.length) ul.appendChild(el("li", "mute", "No addresses yet"));
}

async function save(okText) {
  try {
    M = await saveMine(M.where, M.wallets.map(({ wallet, label }) => ({ wallet, label })));
    say("ok", okText);
  } catch (e) { say("err", "Not saved: " + e.message); }
  paintWhere(); paintList(); positions();
}

$("#addBtn").onclick = () => {
  if (M.where === "viewas") return say("err", 'Read only: pick "Me" under View as to change your list');
  const { ok, bad } = parseLines($("#add").value);
  const have = new Set(M.wallets.map((w) => w.wallet));
  const fresh = ok.filter((w) => !have.has(w.wallet) && have.add(w.wallet));
  if (!fresh.length) return say(bad.length ? "err" : "", bad.length ? "Doesn't look like an address:" + bad.slice(0, 3).join(", ") : ok.length ? "These addresses are already in the list" : "Paste an address");
  if (M.wallets.length + fresh.length > MAX_WALLETS) return say("err", `No more than ${MAX_WALLETS} addresses`);
  M.wallets.push(...fresh);
  $("#add").value = bad.join("\n");
  save("Added: " + fresh.length + (bad.length ? ". Doesn't look like an address:" + bad.slice(0, 3).join(", ") : ""));
};

let posSeq = 0;
async function positions() {
  const box = $("#pos"), seq = ++posSeq;
  if (!M.wallets.length) { box.replaceChildren(el("p", "mute", "Add addresses and your positions will appear here.")); return; }
  const who = M.where === "viewas" ? M.viewAs : "You";
  try { tokens ??= await (await fetch("/api/tokens")).json(); } catch { box.replaceChildren(el("p", "down", "Could not load the token list")); return; }
  const jobs = tokens.filter((t) => t.built).map(async (t) => {
    const addrs = M.wallets.map((w) => w.wallet).filter((w) => chainOf(w) === (CHAIN[t.chain] ?? "evm"));
    if (!addrs.length) return null;
    const r = await fetch("/api/mine?key=" + encodeURIComponent(t.key) + "&addrs=" + encodeURIComponent(addrs.join(",")));
    return r.ok ? { t, d: await r.json() } : null;
  });
  const res = (await Promise.all(jobs)).filter((x) => x && x.d.wallets.some((w) => w.found));
  if (seq !== posSeq) return;
  if (!res.length) { box.replaceChildren(el("p", "mute", who + " has no positions in Baleen tokens yet: none of the addresses appear among holders.")); return; }
  const label = new Map(M.wallets.map((w) => [w.wallet, w.label]));
  const tbl = el("table"), head = el("tr");
  for (const h of ["Token", "Balance", "Share of supply", "Avg entry, cap", "Open P/L", "Realized"]) head.appendChild(el("th", null, h));
  tbl.appendChild(el("thead")).appendChild(head);
  const body = tbl.appendChild(el("tbody"));
  const money = (v) => { const c = el("td", v == null ? "mute" : v >= 0 ? "up" : "down", v == null ? "—" : fmtMoney(v)); return c; };
  const line = (cls, first, x, sup) => {
    const tr = el("tr", cls);
    tr.append(first, el("td", null, fmtTok(x.remaining)), el("td", null, pct(x.pct)), el("td", null, x.entry > 0 ? fmtCap(x.entry * sup) : "—"), money(x.open), money(x.realized));
    return tr;
  };
  for (const { t, d } of res) {
    const name = el("td"), a = el("a", null, d.symbol);
    a.href = ME.bay(t.key); a.title = "Open Bay " + d.symbol + " with your wallets";
    name.appendChild(a);
    body.appendChild(line("", name, d.total, d.supply));
    const found = d.wallets.filter((w) => w.found);
    if (found.length > 1) for (const w of found) body.appendChild(line("sub", el("td", null, label.get(w.wallet) || short(w.wallet)), w, d.supply));
  }
  box.replaceChildren(tbl);
}

async function start() {
  M = await loadMine();
  paintViewAs().catch(() => {});
  paintWhere(); paintList(); positions();
}
window.addEventListener("gate:change", start);
start();
