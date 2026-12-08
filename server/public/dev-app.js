/* Вкладка Dev: сохранённый анализ создателя запуска токена (/api/dev). Сам анализ запускает администратор, страница только показывает. */
const ROUTE = window.DEV_ROUTE;
const $ = (s) => document.querySelector(s);
const nf = (d = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const usd = (v) => (v == null ? "—" : (v < 0 ? "−" : "") + "$" + (Math.abs(v) >= 1000 ? nf(0).format(Math.abs(v)) : nf(2).format(Math.abs(v))));
const pc = (v, d = 2) => (v == null ? "—" : nf(d).format(v) + "%");
const coin = (v, sym) => (v == null ? "—" : nf(v >= 100 ? 0 : v >= 1 ? 2 : 4).format(v) + " " + sym);
const cls = (v) => (v == null || v === 0 ? "mute" : v > 0 ? "up" : "down");
const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "—");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const when = (ms) => (ms == null ? "—" : new Date(ms).toLocaleString("en-US", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }));
const ago = (iso) => { if (!iso) return "—"; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 90 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };
const state = { key: null, list: [], data: null };
async function api(path) { const r = await fetch(path); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }

/* адрес: в обозревателе сети, с кнопкой копирования; кошельки с позицией в токене открываются на Заливе */
const COPY_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.8"/><path d="M10.5 3.5v-.2A1.8 1.8 0 0 0 8.7 1.5H3.8a1.8 1.8 0 0 0-1.8 1.8v4.9a1.8 1.8 0 0 0 1.8 1.8h.2"/></svg>';
const copyBtn = (a) => `<button type="button" class="cp" data-addr="${esc(a)}" title="${esc(a)} — click to copy" aria-label="Copy address ${esc(a)}">${COPY_SVG}</button>`;
const ext = (a) => window.tokenExplorer(state.data.chain, a);
const txLink = (h, text) => (h ? `<a class="mono" href="${ext("0x").replace(/(address|account)\/0x$/, "tx/")}${esc(h)}" target="_blank" rel="noopener" title="${esc(h)}">${esc(text ?? short(h))}</a>` : "—");
const addr = (a, { bay = false } = {}) => (a ? `<a class="mono" href="${bay ? ROUTE.bay(state.key) + "?w=" + encodeURIComponent(a) : ext(a)}" target="_blank" rel="noopener" title="${esc(a)}">${esc(short(a))}</a>${copyBtn(a)}` : '<span class="mute">unknown</span>');
document.addEventListener("click", (e) => {
  const b = e.target.closest(".cp");
  if (!b) return;
  const done = () => { b.classList.add("done"); b.textContent = "✓"; clearTimeout(b._t); b._t = setTimeout(() => { b.classList.remove("done"); b.innerHTML = COPY_SVG; }, 1500); };
  if (navigator.clipboard) navigator.clipboard.writeText(b.dataset.addr).then(done, () => window.prompt("Copy the address", b.dataset.addr));
  else window.prompt("Copy the address", b.dataset.addr);
});

const card = (k, v, s) => `<div class="card"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s || "&nbsp;"}</div></div>`;
const section = (id, html) => { const el = $("#" + id); el.innerHTML = html; el.hidden = !html; };
const unavailable = (part) => `<p class="mute">${esc(part?.reason ?? "not available")}</p>`;
const FATE = { holds: "holds", sold: "sold", passed: "passed on" };

function render() {
  const d = state.data, a = d.audit, info = state.list.find((t) => t.key === state.key);
  $("#bar").innerHTML = a ? `<span>Analysis from ${esc(when(Date.parse(a.at)))} (${esc(ago(a.at))})</span>` : "";
  if (info) { const h = document.createElement("h2"); h.textContent = d.name; $("#bar").prepend(window.tokenId(info, h)); document.title = "Dev " + d.symbol + " — " + window.tokenChainName(info.chain); }
  for (const id of ["share", "recipients", "cluster", "launches", "fees", "money"]) section(id, "");
  $("#cards").innerHTML = "";
  if (!d.built) { $("#verdict").innerHTML = '<div class="dv-empty">No data built for this token yet.</div>'; return; }
  if (!a) { $("#verdict").innerHTML = '<div class="dv-empty">The creator analysis has not been run for this token yet.</div>'; return; }
  if (!a.dev) { $("#verdict").innerHTML = `<div class="dv-empty">The creator of the launch was not found.${a.notes?.length ? " " + esc(a.notes.join("; ")) : ""}</div>`; return; }
  const f = a.flags ?? { flags: [], caution: false };
  const warn = f.flags.filter((x) => x.level === "warn"), info2 = f.flags.filter((x) => x.level !== "warn");
  /* что проверено: без истории переводов ETH связи кошельков не видны — «нет признаков» не значит «кластера нет» */
  const SCOPE = { creator: "Only the creator's own wallet was checked: links to other wallets through ETH transfers are not available on this network.",
    "fee-recipient": "The creator and the wallet receiving its fees were checked; links through ETH transfers are not available on this network." };
  const scope = a.scope && SCOPE[a.scope] ? `<p class="mute">${esc(SCOPE[a.scope])}</p>` : "";
  $("#verdict").innerHTML = `<div class="dv-verdict ${f.caution ? "bad" : warn.length ? "mid" : "ok"}">
    <b>${f.caution ? "Caution: signs from " + f.groups.length + " independent groups agree" : warn.length ? "One group of warning signs" : "No warning signs found"}</b>
    ${f.flags.length ? `<ul>${[...warn, ...info2].map((x) => `<li class="${x.level}">${esc(x.text)}</li>`).join("")}</ul>` : ""}
    ${scope}${a.notes?.length ? `<p class="mute">Not everything was computed: ${esc(a.notes.join("; "))}</p>` : ""}</div>`;
  const s = a.share, r = a.recipients, F = a.fees?.available ? a.fees : null, q0 = a.quote;
  const total = s.inData || F ? (s.inData ? s.pnl : 0) + (F?.usd ?? 0) : null;
  $("#cards").innerHTML = [
    card("Creator", addr(a.dev.wallet), a.dev.at ? "launched " + esc(when(a.dev.at)) : a.dev.block ? "block " + nf(0).format(a.dev.block) : ""),
    card("Took at launch", a.dev.boughtPct != null ? pc(a.dev.boughtPct) : "—", "of supply, in the launch transaction"),
    card("Holds now", s.inData ? pc(s.remainingPct) : "—", s.inData ? "peak " + pc(s.peakPct) : "no position in this token"),
    card("Trading result", s.inData ? `<span class="${cls(s.pnl)}">${s.approx ? "≈ " : ""}${usd(s.pnl)}</span>` : "—", s.inData ? "realized " + usd(s.realized) + " · open " + usd(s.open) : ""),
    ...(F ? [card("Creator fees", coin(F.total, F.quote), (F.usd != null ? "≈ " + usd(F.usd) + " · " : "") + nf(0).format(F.wallets.reduce((n, w) => n + w.claims.length, 0)) + " claims"),
      card("Result with fees", total != null ? `<span class="${cls(total)}">≈ ${usd(total)}</span>` : "—", "trading + fees at today's rate")] : []),
    card("Passed tokens to wallets", nf(0).format(r.count), r.count ? pc(r.gotPct) + " of supply · " + nf(0).format(r.soldShare * 100) + "% of it sold" : "no token transfers out"),
    card("Launches", a.launches?.available ? nf(0).format(a.launches.list.length) : "—", a.launches?.available ? "by this creator" + (a.launches.platformLaunches ? " · " + nf(0).format(a.launches.platformLaunches) + " on the platform" : "") : "not available"),
  ].join("");

  /* 1. куда ушла доля */
  const rows = [["Bought in the pool", s.boughtPct], ["Received by transfer", s.recvPct], ["Sold in the pool", s.soldPct], ["Sold through other wallets", s.relaySoldPct], ["Passed to other wallets", s.sentPct], ...(s.locks?.list?.length ? [["Locked in contracts", s.locks.lockedPct], ["Taken back from locks", s.locks.returnedPct], ["Sold within an hour of taking back", s.locks.soldAfterUnlockPct]] : []), ["Burned", s.burnedPct], ["Holds now", s.remainingPct]];
  section("share", `<h3>Creator's share</h3>
    ${s.inData ? "" : '<p class="mute">The creator has no position in the computed history of this token: it neither bought nor received it (or the history window starts later).</p>'}
    <div class="tbl"><table><tbody>${rows.map(([k, v]) => `<tr><td>${k}</td><td class="num">${pc(v)}</td></tr>`).join("")}</tbody></table></div>
    ${s.relayVia?.length ? `<h4>Sold through</h4><div class="tbl"><table><thead><tr><th>Wallet</th><th>Sold</th><th>USD</th><th>After transfer</th></tr></thead><tbody>${s.relayVia.map((v) => `<tr><td>${addr(v.wallet, { bay: true })}</td><td>${pc(v.soldPct)}</td><td>${usd(v.usd)}</td><td>${v.lagSec < 3600 ? nf(0).format(v.lagSec / 60) + " min" : nf(1).format(v.lagSec / 3600) + " h"}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${s.locks?.list?.length ? `<h4>Locks</h4><div class="tbl"><table><thead><tr><th>Contract</th><th>Locked</th><th>When</th><th>Taken back</th><th>When</th><th>Sold after</th></tr></thead><tbody>${s.locks.list.map((k) => `<tr><td>${addr(k.contract)}</td><td>${pc(k.lockedPct)}</td><td>${esc(when(k.lockedAt != null ? k.lockedAt * 1000 : null))}</td><td>${pc(k.returnedPct)}</td><td>${esc(when(k.returnedAt != null ? k.returnedAt * 1000 : null))}</td><td class="${k.soldAfterPct > 0 ? "down" : ""}">${pc(k.soldAfterPct)}${k.lagSec != null ? ` <span class="mute">after ${nf(0).format(k.lagSec / 60)} min</span>` : ""}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${s.senders?.length ? `<h4>Who sent tokens to the creator</h4><div class="tbl"><table><thead><tr><th>Wallet</th><th>Share</th><th>Transfers</th></tr></thead><tbody>${s.senders.map((x) => `<tr><td>${addr(x.wallet, { bay: true })}</td><td>${pc(x.pct)}</td><td>${x.n}</td></tr>`).join("")}</tbody></table></div>` : ""}`);

  /* 2. получатели */
  section("recipients", r.count ? `<h3>Wallets the creator passed tokens to <span class="mute">${nf(0).format(r.count)} · now hold ${pc(r.holdsPct)} · result <span class="${cls(r.pnl)}">${usd(r.pnl)}</span></span></h3>
    <div class="tbl"><table><thead><tr><th>Wallet</th><th>Got</th><th>Then</th><th>Holds</th><th>Sold</th><th>Passed on</th><th>Bought itself</th><th>Result</th></tr></thead><tbody>
    ${r.list.map((x) => `<tr><td>${addr(x.wallet, { bay: true })}</td><td>${pc(x.gotPct)}</td><td><span class="role ${x.fate}">${FATE[x.fate]}</span>${x.onward ? ` <span class="mute">→ ${x.onward}</span>` : ""}</td><td>${pc(x.holdsPct)}</td><td>${pc(x.soldPct)}</td><td>${pc(x.passedPct)}</td><td>${pc(x.boughtPct)}</td><td class="${cls(x.pnl)}">${x.approx ? "≈ " : ""}${usd(x.pnl)}</td></tr>`).join("")}
    </tbody></table></div>${r.count > r.list.length ? `<p class="mute">Showing the largest ${r.list.length}.</p>` : ""}` : "");

  /* кластер */
  const c = a.cluster;
  section("cluster", c && c.size > 1 ? `<h3>Creator's cluster <span class="mute">${c.size} wallets linked by token transfers · holds ${pc(c.sharePct)} of ${pc(c.peakPct)} at peak · result <span class="${cls(c.pnl)}">${c.approx ? "≈ " : ""}${usd(c.pnl)}</span></span></h3>
    <p class="mute">Same rules as on <a href="${ROUTE.bubbles(state.key)}">Bubbles</a>.</p>
    <div class="tbl"><table><thead><tr><th>Wallet</th><th>Role</th><th>Holds</th><th>Peak</th><th>Result</th></tr></thead><tbody>
    ${c.wallets.map((w) => `<tr><td>${addr(w.wallet, { bay: true })}${w.wallet === a.dev.wallet ? ' <span class="tag dev">Dev</span>' : ""}</td><td><span class="role ${w.role}">${w.role}</span></td><td>${pc(w.sharePct)}</td><td>${pc(w.peakPct)}</td><td class="${cls(w.pnl)}">${usd(w.pnl)}</td></tr>`).join("")}
    </tbody></table></div>` : "");

  /* 4. запуски */
  const L = a.launches;
  const many = L?.available && new Set(L.list.map((x) => x.wallet).filter(Boolean)).size > 1;
  const liq = (x) => (x.liqQuote != null ? coin(x.liqQuote, q0) + (x.reserveUsd != null ? ` <span class="mute">${usd(x.reserveUsd)}</span>` : "") : usd(x.reserveUsd));
  const PHASE = { 0: "on the curve", 2: "pool" };
  section("launches", `<h3>Launches by this creator${many ? " and linked wallets" : ""}</h3>${!L?.available ? unavailable(L) : `
    ${L.linked?.length ? `<p class="mute">Linked: ${L.linked.map((x) => addr(x.wallet) + " — " + esc(x.why)).join("; ")}.</p>` : ""}
    <div class="tbl"><table><thead><tr><th>Token</th>${many ? "<th>Wallet</th>" : ""}<th>Launched</th><th>Liquidity</th><th>Valuation</th><th>Volume 24h</th><th>State</th></tr></thead><tbody>
    ${L.list.map((x) => `<tr class="${x.self ? "self" : ""}"><td>${x.key ? `<a href="${ROUTE.url(x.key)}">${esc(x.symbol ?? short(x.token))}</a>` : `<a href="${ext(x.token)}" target="_blank" rel="noopener">${esc(x.symbol ?? short(x.token))}</a>`}${copyBtn(x.token)}${x.self ? ' <span class="tag">this token</span>' : ""}</td>${many ? `<td>${addr(x.wallet)}</td>` : ""}<td>${esc(when(x.at))}</td><td>${liq(x)}${x.thinLiquidity ? ' <span class="warn-mark" title="Liquidity is below 1% of the valuation">⚠</span>' : ""}</td><td class="${x.thinLiquidity ? "mute" : ""}">${usd(x.fdvUsd)}</td><td>${usd(x.volume24h)}</td><td>${x.dead ? '<span class="mute">no trading</span>' : '<span class="up">trading</span>'}${PHASE[x.phase] ? ` <span class="mute">· ${PHASE[x.phase]}</span>` : ""}</td></tr>`).join("")}
    </tbody></table></div>${L.list.some((x) => x.liqQuote != null) ? `<p class="mute">Liquidity is read from the chain: the launch curve's balance, or the platform's pool (≈ twice its ${esc(q0)} side). Other pools of the token are not counted.</p>` : ""}${L.truncated ? '<p class="mute">The creator\'s history is long: only its earlier part was read.</p>' : ""}`}`);

  /* комиссии создателя */
  section("fees", F ? `<h3>Creator fees <span class="mute">${coin(F.total, F.quote)}${F.usd != null ? " · ≈ " + usd(F.usd) : ""}</span></h3>
    ${F.wallets.map((w) => `<h4>${addr(w.wallet)} <span class="mute">${esc(w.role)} · ${coin(w.total, F.quote)}</span></h4>${w.claims.length ? `<div class="tbl"><table><thead><tr><th>Date</th><th>Amount</th><th>Transaction</th></tr></thead><tbody>${w.claims.map((k) => `<tr><td>${esc(when(k.at))}</td><td>${coin(k.value, F.quote)}</td><td>${txLink(k.tx)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="mute">No fees claimed.</p>'}`).join("")}
    <p class="mute">Claims from the platform's fee escrow; fees not yet claimed are not counted.</p>` : a.fees && !a.fees.available ? `<h3>Creator fees</h3>${unavailable(a.fees)}` : "");

  /* 3. деньги */
  const M = a.money, q = M?.quote ?? a.quote;
  const fu = M?.funder;
  const KIND = { wallet: "a personal wallet", service: "an exchange or service (many transactions): not a link", contract: "a contract (bridge or app)", bridge: "a bridge deposit from the parent chain" };
  section("money", `<h3>Creator funds</h3>${!M?.available ? unavailable(M) : `
    <div class="cards">${[
      card("First funding", fu ? coin(fu.value, q) : "—", fu ? (fu.kind === "bridge" ? esc(KIND.bridge) + (fu.l1 ? ", sender on the parent chain " + `<span class="mono" title="${esc(fu.l1)}">${esc(short(fu.l1))}</span>` + copyBtn(fu.l1) : "") : fu.wallet ? "from " + addr(fu.wallet) + " · " + esc(KIND[fu.kind] ?? fu.kind) : "internal transfer from a contract") + " · " + esc(when(fu.at)) : "not found"),
      card("Same funder", fu?.sharedDevs != null ? nf(0).format(fu.sharedDevs) : "—", fu?.funded != null ? "other creators among " + nf(0).format(fu.funded) + " wallets it funded" : fu?.kind === "service" ? "a service: not checked" : ""),
      card("Sent out", coin(M.outTotal, q), nf(0).format(M.txs) + " transactions" + (M.truncated ? " (read partly)" : "")),
      ...(M.inTotal != null ? [card("Received", coin(M.inTotal, q), "")] : []),
    ].join("")}</div>
    ${fu?.shared?.length ? `<h4>Other creators funded by the same wallet</h4><p>${fu.shared.map((w) => addr(w)).join(" ")}</p>` : ""}
    ${M.outflows?.length ? `<h4>Where the money went</h4><div class="tbl"><table><thead><tr><th>To</th><th>Amount</th><th>Transfers</th><th>Kind</th></tr></thead><tbody>${M.outflows.map((o) => `<tr><td>${addr(o.to)}</td><td>${coin(o.value, q)}</td><td>${o.n}</td><td>${o.contract == null ? "—" : o.contract ? "contract" : "wallet"}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${M.inflows?.length ? `<h4>Where the money came from</h4><div class="tbl"><table><thead><tr><th>From</th><th>Amount</th><th>Transfers</th></tr></thead><tbody>${M.inflows.map((o) => `<tr><td>${addr(o.from)}</td><td>${coin(o.value, q)}</td><td>${o.n}</td></tr>`).join("")}</tbody></table></div>` : ""}
    ${M.limits?.length ? `<p class="mute">Limits: ${esc(M.limits.join("; "))}.</p>` : ""}`}`);
}

async function load(key) {
  state.key = key;
  try { localStorage.setItem("baleen-last-token", key); } catch { /* без запоминания */ }
  history.replaceState(null, "", ROUTE.url(key));
  state.picker?.setCurrent(key);
  const links = { navbay: ROUTE.bay(key), navpos: ROUTE.positions(key), navbub: ROUTE.bubbles(key), navdev: ROUTE.url(key) };
  for (const [id, href] of Object.entries(links)) { const a = document.getElementById(id); if (a) a.href = href; }
  $("#verdict").innerHTML = ""; $("#cards").innerHTML = "";
  try { state.data = await api("/api/dev?key=" + encodeURIComponent(key)); } catch (e) { $("#bar").innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
  render();
}

async function init() {
  let mw = null;
  try { mw = await import("/my-wallets.js"); } catch { /* без своих кошельков */ }
  let list = await api("/api/tokens");
  try { if (mw) { const mine = (await mw.loadMine()).wallets.map((w) => w.wallet); if (mine.length) list = await mw.orderTokens(list, mine); } } catch { /* без сводки своих позиций */ }
  state.list = list;
  state.picker = (await import("/token-picker.js")).mountPicker($("#tabs"), { list, summary: mw?.lastSummary ?? null, onPick: load });
  const first = list.find((t) => t.built);
  if (first) load(ROUTE.key() || first.key); else $("#bar").innerHTML = '<span class="err">No data built yet.</span>';
}
init();
