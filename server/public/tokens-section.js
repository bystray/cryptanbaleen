// Раздел Tokens на /admin/wallets: что помеченные кошельки держат в сети. Открытие читает сохранённое, в сеть ходит только кнопка.
import { CATEGORIES, categoryColor } from "/labels-core.js";
import { tokenRows, withoutServices, junkTokens, fmtAmount, fmtPct } from "/tokens-core.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const short = (w) => w.slice(0, 6) + "…" + w.slice(-4);
const PAGE = 200; // строк за раз: у активных кошельков тысячи раздач

/** people(labels) — те же «люди», что в разделе Labels; networks — { сеть: { name, explorer } }. */
export function makeTokensSection({ root, people, labels, networks }) {
  let stored = null, busy = false, limit = PAGE;
  const filter = { cat: "", person: "", chain: "", two: true, hide: true, q: "" }, open = new Set();

  const select = (label, key, list) => {
    const s = el("select"); s.setAttribute("aria-label", label);
    for (const [v, t] of list) { const o = el("option", null, t); o.value = v; s.append(o); }
    s.value = list.some(([v]) => v === filter[key]) ? filter[key] : "";
    filter[key] = s.value;
    s.addEventListener("change", () => { filter[key] = s.value; limit = PAGE; render(); });
    return s;
  };

  const bar = el("div", "tok-bar"), info = el("p", "muted"), warns = el("div"), list = el("div");
  info.setAttribute("role", "status");
  root.replaceChildren(bar, info, warns, list);

  async function api(body) {
    const r = await fetch("/api/admin/holdings", body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  }

  /** Люди после фильтров по типу и человеку, у каждого — кошельки нужной сети: их читает таблица и обновляет кнопка. */
  function chosen() {
    return withoutServices(people(labels())).filter((p) => (!filter.cat || p.labels.some((l) => l.category === filter.cat)) && (!filter.person || p.key === filter.person))
      .map((p) => ({ ...p, labels: p.labels.filter((l) => !filter.chain || l.wallet.startsWith("0x") !== (filter.chain === "solana")) }))
      .filter((p) => p.labels.length);
  }
  const walletsOf = (ps) => [...new Set(ps.flatMap((p) => p.labels.map((l) => l.wallet)))];

  async function update() {
    const ws = walletsOf(chosen());
    busy = true; let done = 0, failed = 0;
    for (const w of ws) {
      render("Updating " + (done + 1) + " of " + ws.length + " · " + short(w) + "…");
      try {
        const r = await api({ wallet: w });
        stored.wallets[w] = r.snapshot;
        if (r.snapshot.error) failed++;
      } catch (e) { failed++; stored.wallets[w] = { at: null, tokens: [], ...stored.wallets[w], error: e.message }; }
      done++;
    }
    busy = false;
    render("Updated " + (done - failed) + " of " + ws.length + (failed ? ", failed " + failed : "") + ".");
  }

  function controls() {
    const all = withoutServices(people(labels()));
    const two = el("button", "chip", "Held by 2+"); two.type = "button"; two.setAttribute("aria-pressed", String(filter.two));
    two.addEventListener("click", () => { filter.two = !filter.two; limit = PAGE; render(); });
    const junk = el("button", "chip", "Hide junk"); junk.type = "button"; junk.setAttribute("aria-pressed", String(filter.hide));
    junk.title = "Airdrops and dust: the same amount at different people, round numbers, links in the name. Site tokens are never hidden.";
    junk.addEventListener("click", () => { filter.hide = !filter.hide; limit = PAGE; render(); });
    const q = el("input"); q.type = "search"; q.placeholder = "Token or address"; q.setAttribute("aria-label", "Search tokens"); q.value = filter.q;
    q.addEventListener("input", () => { filter.q = q.value; limit = PAGE; table(); });
    const n = walletsOf(chosen()).length;
    const go = el("button", "main", "Update (" + n + (n === 1 ? " wallet)" : " wallets)")); go.type = "button"; go.disabled = busy || !n || !stored.configured;
    go.addEventListener("click", update);
    bar.replaceChildren(
      select("Type", "cat", [["", "All types"], ...CATEGORIES.filter(([k]) => all.some((p) => p.labels.some((l) => l.category === k)))]),
      select("Person", "person", [["", "All people"], ...all.map((p) => [p.key, p.labels[0].name]).sort((a, b) => a[1].localeCompare(b[1]))]),
      select("Network", "chain", [["", "All networks"], ...Object.entries(networks).map(([k, n]) => [k, n.name])]),
      two, junk, q, el("span", "spacer"), go);
  }

  /** Держатели одного токена: человек, кошелёк со ссылкой на обозреватель, остаток и доля. */
  function holdersOf(row) {
    const t = el("table", "sub"), head = el("tr");
    for (const [text, cls] of [["Who holds"], ["Wallet"], ["Balance", "num"], ["% supply", "num"]]) head.append(el("th", cls, text));
    t.append(head);
    for (const h of row.holders) {
      const tr = el("tr"), who = el("td"), dot = el("span", "dot"), wallet = el("td"), a = el("a", null, short(h.wallet) + " ↗");
      dot.style.background = categoryColor(h.category);
      who.append(dot, h.name);
      a.href = networks[row.chain].explorer + h.wallet; a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; a.title = h.wallet;
      wallet.append(a);
      tr.append(who, wallet, el("td", "num", fmtAmount(h.amount)), el("td", "num", fmtPct(h.pct)));
      t.append(tr);
    }
    return t;
  }

  /** Сколько помеченных кошельков не считается из-за типа Exchange or service. */
  function skipped() {
    const all = people(labels()), n = walletsOf(all).length - walletsOf(withoutServices(all)).length;
    return n ? " · " + n + " exchange or service not counted" : "";
  }

  function table() {
    const ps = chosen(), ws = walletsOf(ps), two = filter.two && ps.length > 1, all = tokenRows(ps, stored.wallets, stored.sites, { ...filter, two });
    const junk = filter.hide ? junkTokens(withoutServices(people(labels())), stored.wallets, stored.sites) : null;
    const view = junk ? all.filter((r) => !junk.has(r.chain + "|" + r.token)) : all;
    const chip = bar.querySelector(".chip"); chip.disabled = ps.length < 2; chip.setAttribute("aria-pressed", String(two));
    const loaded = ws.filter((w) => stored.wallets[w]?.at), times = loaded.map((w) => stored.wallets[w].at);
    if (!busy) info.textContent = view.length + (view.length === 1 ? " token · " : " tokens · ") + loaded.length + " of " + ws.length + " wallets loaded" + (all.length > view.length ? " · " + (all.length - view.length) + " junk hidden" : "") + skipped() +
      (times.length ? " · oldest data " + new Date(Math.min(...times)).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
    warns.replaceChildren();
    if (!stored.configured) warns.append(el("p", "warn", "The Alchemy key is not set on the server: balances cannot be updated."));
    for (const w of ws) {
      const s = stored.wallets[w];
      if (s?.error) warns.append(el("p", "warn", short(w) + ": " + s.error + (s.at ? ". Showing data from " + new Date(s.at).toLocaleDateString("en-GB") + "." : ". No data yet.")));
      if (s?.truncated) warns.append(el("p", "warn", short(w) + ": too many tokens, the list is cut."));
    }
    if (!view.length) { list.replaceChildren(el("p", "muted", !loaded.length ? "No data yet: press Update." : all.length ? "Everything here looks like junk. Turn off “Hide junk” to see it." : two ? "No token is held by two or more people. Turn off “Held by 2+” to see all." : "Nothing found.")); return; }
    const t = el("table", "tbl"), cols = el("colgroup"), head = el("tr");
    for (const w of ["46%", "12%", "24%", "18%"]) { const c = el("col"); c.style.width = w; cols.append(c); }
    for (const [text, cls] of [["Token"], ["People", "num"], ["Balance", "num"], ["% supply", "num"]]) head.append(el("th", cls, text));
    const thead = el("thead"), body = el("tbody"); thead.append(head); t.append(cols, thead, body);
    for (const row of view.slice(0, limit)) {
      const tr = el("tr"), name = el("td"), id = row.chain + "|" + row.token, b = el("button", "tok-btn");
      b.type = "button"; b.setAttribute("aria-expanded", String(open.has(id))); b.title = row.token;
      b.append(el("span", null, open.has(id) ? "▾" : "▸"), el("strong", null, row.symbol || short(row.token)), el("span", "muted", networks[row.chain].name));
      b.addEventListener("click", () => { if (open.has(id)) open.delete(id); else open.add(id); table(); });
      name.append(b);
      if (row.site) { const a = el("a", null, "Bay →"); a.href = "/bay/" + encodeURIComponent(row.site); name.append(a); }
      tr.append(name, el("td", "num", String(row.people)), el("td", "num", fmtAmount(row.amount)), el("td", "num", fmtPct(row.pct)));
      body.append(tr);
      if (open.has(id)) { const dt = el("tr", "dt"), td = el("td"); td.colSpan = 4; td.append(holdersOf(row)); dt.append(td); body.append(dt); }
    }
    list.replaceChildren(t);
    if (view.length > limit) {
      const more = el("button", "more", "Show more (" + (view.length - limit) + ")"); more.type = "button";
      more.addEventListener("click", () => { limit += PAGE; table(); });
      list.append(more);
    }
  }

  function render(status) {
    controls();
    if (status) info.textContent = status;
    table();
    if (status && !busy) info.textContent = status + " " + info.textContent;
  }

  return {
    async show() {
      if (busy) return;
      try { if (!stored) { info.textContent = "Loading…"; stored = await api(); } render(); }
      catch (e) { info.textContent = "Failed to load: " + e.message; }
    },
  };
}
