/* Адрес страницы Залива со своими кошельками. Боевая me.html ведёт на bay.html?t=ключ; новая (sea-me.html) задаёт window.ME_ROUTE. */
const ME = window.ME_ROUTE || { bay: (key) => "/bay.html?t=" + encodeURIComponent(key) + "&mine=1" };
import { loadMine, saveMine, parseLines, chainOf, MAX_WALLETS, getViewAs, setViewAs } from "/my-wallets.js";
import { loadLabels, viewAsPeople } from "/labels.js";
import { groupWallets, splitPositions } from "/me-core.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const nf = (d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const fmtTok = (v) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
const fmtCap = (v) => { const a = Math.abs(v), s = v < 0 ? "−" : ""; for (const [b, w] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (a >= b) return s + "$" + nf(2).format(a / b) + " " + w; return s + "$" + Math.round(a); };
const fmtMoney = (v) => (v < 0 ? "−" : "+") + "$" + (Math.abs(v) >= 1000 ? nf(0).format(Math.abs(v)) : nf(2).format(Math.abs(v)));
const plural = (n, word, many = "s") => `${n} ${word}${n === 1 ? "" : many}`;
const fmtValue = (v) => "$" + (v >= 100 ? nf(0) : nf(2)).format(v);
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
  sel.onchange = () => { expanded = null; form = null; const p = people.find((x) => x.title === sel.value); setViewAs(p ? { title: p.title, name: p.name } : null); start(); };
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

/* какая форма открыта ({ id, kind: "add" | "name" } или { kind: "new" }), открыты ли закрытые позиции и какие токены развёрнуты */
let form = null, closedOpen = false, expanded = null;
const groupId = (g) => (g.wallets[0].label.trim() ? g.name.toLowerCase() : g.wallets[0].wallet);

function button(cls, text, label, onclick) {
  const b = el("button", cls, text);
  b.type = "button"; b.onclick = onclick;
  if (label) { b.title = label; b.setAttribute("aria-label", label); }
  return b;
}
function field(placeholder, label, value = "", maxLength) {
  const i = el("input");
  i.value = value; i.placeholder = placeholder; i.spellcheck = false; i.autocomplete = "off"; i.setAttribute("aria-label", label);
  if (maxLength) i.maxLength = maxLength;
  return i;
}
/** Форма в карточке: Enter или кнопка отправляют, Esc и Cancel закрывают. */
function inlineForm(inputs, okText, submit) {
  const f = el("form", "wf"), row = el("div", "wf-row");
  const ok = el("button", "go", okText);
  ok.type = "submit";
  row.append(ok, button("btn", "Cancel", null, () => { form = null; say("", ""); paintList(); }));
  f.append(...inputs, row);
  f.onsubmit = (e) => { e.preventDefault(); submit(); };
  f.onkeydown = (e) => { if (e.key === "Escape") { form = null; paintList(); } };
  return f;
}
const openForm = (next) => { form = next; say("", ""); paintList(); $("#groups form input")?.focus(); };

/** Добавляет адреса из строки в кошелёк с названием name (без названия берётся подпись после адреса). */
function addAddresses(text, name) {
  const { ok, bad } = parseLines(text);
  if (bad.length || !ok.length) return say("err", bad.length ? "Doesn't look like an address: " + bad.slice(0, 3).join(", ") : "Paste an address");
  const have = new Map(M.wallets.map((w) => [w.wallet, w.label || short(w.wallet)]));
  const fresh = [];
  for (const w of ok) {
    if (have.has(w.wallet)) continue;
    have.set(w.wallet, name);
    fresh.push({ wallet: w.wallet, label: name || w.label });
  }
  if (!fresh.length) return say("err", "Already in your list: " + have.get(ok[0].wallet));
  if (M.wallets.length + fresh.length > MAX_WALLETS) return say("err", `No more than ${MAX_WALLETS} addresses`);
  M.wallets.push(...fresh);
  form = null;
  save("Added: " + fresh.length);
}

/** Карточка кошелька: название, адреса и всё управление ими. В режиме «View as» только чтение. */
function walletCard(g, readOnly) {
  const card = el("div", "wg"), id = groupId(g), named = !!g.wallets[0].label.trim(), head = el("div", "wg-h");
  const editing = form?.id === id ? form.kind : null;
  head.appendChild(el("b", null, g.name));
  if (!readOnly) head.appendChild(button("ib", "✎", "Rename " + g.name, () => openForm({ id, kind: "name" })));
  card.appendChild(head);
  if (editing === "name") {
    const inp = field("wallet name", "Name of " + g.name, named ? g.name : "", 40);
    card.appendChild(inlineForm([inp], "Save", () => {
      const name = inp.value.trim();
      if (!name) return say("err", "Type a name");
      for (const w of g.wallets) w.label = name;
      form = null; expanded = null;
      save("Saved");
    }));
  }
  for (const w of g.wallets) {
    const line = el("div", "wa"), addr = el("span", "ad", short(w.wallet));
    addr.title = w.wallet;
    line.append(el("span", "ch", chainOf(w.wallet) === "evm" ? "EVM" : "SOL"), addr);
    if (!readOnly) line.appendChild(button("ib x", "×", "Remove " + short(w.wallet), () => {
      M.wallets = M.wallets.filter((v) => v !== w); form = null; save("Removed " + short(w.wallet));
    }));
    card.appendChild(line);
  }
  if (readOnly) return card;
  if (editing === "add") {
    const inp = field("paste address, Enter", "Address to add to " + g.name);
    card.appendChild(inlineForm([inp], "Add", () => addAddresses(inp.value, g.wallets[0].label.trim())));
  } else if (named) card.appendChild(button("wl", "+ address", "Add an address to " + g.name, () => openForm({ id, kind: "add" })));
  else if (editing !== "name") card.appendChild(button("wl", "name this wallet", null, () => openForm({ id, kind: "name" })));
  return card;
}

/** Последняя карточка: новый кошелёк с названием и первым адресом. */
function newCard() {
  if (form?.kind !== "new" && M.wallets.length) return button("wg-new", "+ new wallet", null, () => openForm({ kind: "new" }));
  const card = el("div", "wg");
  card.appendChild(el("b", null, "New wallet"));
  const name = field("name, e.g. main", "Name of the new wallet", "", 40), addr = field("0x… or Solana address", "Address of the new wallet");
  card.appendChild(inlineForm([name, addr], "Add", () => addAddresses(addr.value, name.value.trim())));
  return card;
}

function paintList() {
  const readOnly = M.where === "viewas", groups = groupWallets(M.wallets);
  $("#count").textContent = M.wallets.length ? `${plural(groups.length, "wallet")} · ${plural(M.wallets.length, "address", "es")}` : "";
  $("#groups").replaceChildren(...groups.map((g) => walletCard(g, readOnly)), ...(readOnly ? [] : [newCard()]));
}

async function save(okText) {
  try {
    M = await saveMine(M.where, M.wallets.map(({ wallet, label }) => ({ wallet, label })));
    say("ok", okText);
  } catch (e) { say("err", "Not saved: " + e.message); }
  paintWhere(); paintList(); positions();
}

let posSeq = 0;
async function positions() {
  const box = $("#pos"), seq = ++posSeq;
  $("#openPl").replaceChildren();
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
  paintPositions(splitPositions(res.map(({ t, d }) => ({ key: t.key, d })), M.wallets));
}

const tone = (v) => (v == null ? "mute" : v >= 0 ? "up" : "down");
const money = (v) => (v == null ? "—" : fmtMoney(v));

/** Ячейка из двух строк: главное значение и мелкая подпись под ним. */
function cell(main, cls, note) {
  const td = el("td");
  td.appendChild(el("div", cls, main));
  if (note) td.appendChild(el("div", "note", note));
  return td;
}

function tokenLink(x) {
  const a = el("a", null, x.symbol);
  a.href = ME.bay(x.key); a.title = "Open Bay " + x.symbol + " with your wallets";
  return a;
}

function table(heads) {
  const tbl = el("table", "pt"), head = el("tr");
  for (const h of heads) head.appendChild(el("th", null, h));
  tbl.appendChild(el("thead")).appendChild(head);
  return { tbl, body: tbl.appendChild(el("tbody")) };
}

/** Открытые позиции по стоимости (токен разворачивается в кошельки), закрытые — под кнопкой. */
function paintPositions(p) {
  const box = $("#pos");
  box.replaceChildren();
  $("#openPl").replaceChildren();
  if (p.open.length) $("#openPl").append("open P/L total ", el("b", tone(p.openPl), fmtMoney(p.openPl)));
  expanded ??= new Set(p.open.slice(0, 1).map((x) => x.key));

  const line = (tr, first, x) => tr.append(first,
    cell(x.held ? (x.value == null ? "—" : fmtValue(x.value)) : "sold", x.held ? "" : "mute", x.held ? fmtTok(x.remaining) + " · " + pct(x.pct) : ""),
    cell(x.held && x.entryCap ? fmtCap(x.entryCap) : "—"),
    cell(x.held ? money(x.open) : "—", x.held ? tone(x.open) : "mute", Math.abs(x.realized) >= 0.005 ? "realized " + fmtMoney(x.realized) : ""));

  if (p.open.length) {
    const { tbl, body } = table(["Token", "Value", "Avg entry, cap", "Open P/L"]);
    for (const x of p.open) {
      const tr = el("tr"), name = el("td"), subs = [];
      if (x.parts.length > 1) {
        const btn = el("button", "tw");
        btn.type = "button"; btn.setAttribute("aria-label", "Wallets holding " + x.symbol);
        const set = () => {
          const on = expanded.has(x.key);
          btn.textContent = on ? "▾" : "▸"; btn.setAttribute("aria-expanded", String(on));
          for (const s of subs) s.hidden = !on;
        };
        btn.onclick = () => { expanded.has(x.key) ? expanded.delete(x.key) : expanded.add(x.key); set(); };
        name.appendChild(btn);
        for (const w of x.parts) { const s = el("tr", "sub"); line(s, el("td", null, w.name), w); subs.push(s); }
        name.appendChild(tokenLink(x));
        line(tr, name, x);
        body.append(tr, ...subs);
        set();
      } else {
        name.append(el("span", "tw"), tokenLink(x));
        line(tr, name, x);
        body.appendChild(tr);
      }
    }
    box.appendChild(tbl);
  } else box.appendChild(el("p", "mute", "No open positions."));

  if (!p.closed.length) return;
  const btn = el("button", "closed-btn"), { tbl, body } = table(["Token", "Realized"]);
  btn.type = "button";
  for (const x of p.closed) {
    const tr = el("tr"), name = el("td");
    name.appendChild(tokenLink(x));
    tr.append(name, el("td", tone(x.realized), fmtMoney(x.realized)));
    body.appendChild(tr);
  }
  const set = () => {
    btn.replaceChildren(`${closedOpen ? "▾" : "▸"} Closed positions (${p.closed.length}) · realized `, el("span", tone(p.closedPl), fmtMoney(p.closedPl)));
    btn.setAttribute("aria-expanded", String(closedOpen)); tbl.hidden = !closedOpen;
  };
  btn.onclick = () => { closedOpen = !closedOpen; set(); };
  set();
  box.append(btn, tbl);
}

async function start() {
  M = await loadMine();
  paintViewAs().catch(() => {});
  paintWhere(); paintList(); positions();
}
window.addEventListener("gate:change", start);
start();
