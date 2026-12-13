// Раздел Tokens на /admin/wallets: что помеченные кошельки держат в сети. Открытие читает сохранённое, в сеть ходит только кнопка.
import { CATEGORIES, categoryColor } from "/labels-core.js";
import { tokenRows, withoutServices, junkTokens, viewRows, candidates, lastCheck, RECHECK_MS, fmtAmount, fmtPct } from "/tokens-core.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const short = (w) => w.slice(0, 6) + "…" + w.slice(-4);
const PAGE = 200; // строк за раз: у активных кошельков тысячи раздач
const CHUNK = 150; // токенов в одном запросе проверки: пять обращений сервера к DexScreener

/** people(labels) — те же «люди», что в разделе Labels; networks — { сеть: { name, explorer } }. */
export function makeTokensSection({ root, people, labels, networks }) {
  let stored = null, busy = false, limit = PAGE;
  const filter = { cat: "", person: "", chain: "", view: "", two: true, hide: true, q: "" }, open = new Set();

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

  /** Все люди без служб, все их токены и раздачи среди них: по этому считаются белый список и новые. */
  function everything() {
    const ps = withoutServices(people(labels()));
    return { rows: tokenRows(ps, stored.wallets, stored.sites), junk: junkTokens(ps, stored.wallets, stored.sites) };
  }
  const unchecked = () => { const { rows, junk } = everything(); return candidates(rows, stored.verdicts, junk); };

  async function check() {
    const list = unchecked();
    busy = true; let done = 0, failed = 0, error = "";
    for (let i = 0; i < list.length && !error; i += CHUNK) {
      render("Checking the market " + done + " of " + list.length + "…");
      try {
        const r = await api({ check: list.slice(i, i + CHUNK) });
        Object.assign(stored.verdicts, r.verdicts); failed += r.failed; done += Math.min(CHUNK, list.length - i);
      } catch (e) { error = e.message; }
    }
    busy = false;
    if (!error && filter.view === "all") filter.view = "good"; // после проверки показываем, что прошло
    render(error ? "Check stopped: " + error + "." : "Checked " + (done - failed) + " tokens" + (failed ? ", no answer for " + failed : "") + ".");
  }

  async function mark(row, good) {
    try { Object.assign(stored.verdicts, (await api({ mark: { chain: row.chain, token: row.token, good } })).verdicts); render(); }
    catch (e) { render("Not saved: " + e.message + "."); }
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
    const pending = unchecked().length;
    const scan = el("button", null, "Check new tokens (" + pending + ")"); scan.type = "button"; scan.disabled = busy || !pending;
    scan.title = "Ask DexScreener which of the new tokens have a market. Runs by itself once a month.";
    scan.addEventListener("click", check);
    const n = walletsOf(chosen()).length;
    const go = el("button", "main", "Update (" + n + (n === 1 ? " wallet)" : " wallets)")); go.type = "button"; go.disabled = busy || !n || !stored.configured;
    go.addEventListener("click", update);
    bar.replaceChildren(
      select("View", "view", [["good", "White list"], ["new", "New"], ["all", "All tokens"]]),
      select("Type", "cat", [["", "All types"], ...CATEGORIES.filter(([k]) => all.some((p) => p.labels.some((l) => l.category === k)))]),
      select("Person", "person", [["", "All people"], ...all.map((p) => [p.key, p.labels[0].name]).sort((a, b) => a[1].localeCompare(b[1]))]),
      select("Network", "chain", [["", "All networks"], ...Object.entries(networks).map(([k, n]) => [k, n.name])]),
      two, junk, q, el("span", "spacer"), scan, go);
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
    if (row.site) return t;
    const listed = !!stored.verdicts[row.chain + "|" + row.token]?.good, box = el("div"), b = el("button", null, listed ? "Remove from white list" : "Add to white list");
    b.type = "button"; b.addEventListener("click", () => mark(row, !listed));
    box.append(t, b);
    return box;
  }

  /** Сколько помеченных кошельков не считается из-за типа Exchange or service. */
  function skipped() {
    const all = people(labels()), n = walletsOf(all).length - walletsOf(withoutServices(all)).length;
    return n ? " · " + n + " exchange or service not counted" : "";
  }

  const checkedAt = () => { const t = lastCheck(stored.verdicts); return t ? " · market checked " + new Date(t).toLocaleDateString("en-GB") : ""; };
  function emptyText(total, two, newAt) {
    if (filter.view === "good") return lastCheck(stored.verdicts) ? "No token from the white list here." + (two ? " Turn off “Held by 2+” to see more." : "") : "The white list is empty: press Check new tokens.";
    if (filter.view === "new") return "No unchecked token is held by " + newAt + " or more people.";
    if (total) return "Everything here looks like junk. Turn off “Hide junk” to see it.";
    return two ? "No token is held by two or more people. Turn off “Held by 2+” to see all." : "Nothing found.";
  }

  function table() {
    // в New свой порог по числу людей, поэтому «двое и больше» там не участвует; раздачи в белом списке не прячутся
    const ps = chosen(), ws = walletsOf(ps), two = filter.view !== "new" && filter.two && ps.length > 1, newAt = Math.min(3, ps.length);
    const [chip, hideChip] = bar.querySelectorAll(".chip");
    chip.disabled = filter.view === "new" || ps.length < 2; chip.setAttribute("aria-pressed", String(two));
    hideChip.disabled = filter.view !== "all"; hideChip.setAttribute("aria-pressed", String(filter.view === "new" || (filter.view === "all" && filter.hide)));
    const all = tokenRows(ps, stored.wallets, stored.sites, { ...filter, two });
    const view = viewRows(all, { view: filter.view, verdicts: stored.verdicts, junk: everything().junk, hide: filter.hide, newAt });
    const loaded = ws.filter((w) => stored.wallets[w]?.at), times = loaded.map((w) => stored.wallets[w].at);
    if (!busy) info.textContent = view.length + (view.length === 1 ? " token · " : " tokens · ") + loaded.length + " of " + ws.length + " wallets loaded" + (filter.view === "all" && all.length > view.length ? " · " + (all.length - view.length) + " junk hidden" : "") + checkedAt() + skipped() +
      (times.length ? " · oldest data " + new Date(Math.min(...times)).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
    warns.replaceChildren();
    if (!stored.configured) warns.append(el("p", "warn", "The Alchemy key is not set on the server: balances cannot be updated."));
    for (const w of ws) {
      const s = stored.wallets[w];
      if (s?.error) warns.append(el("p", "warn", short(w) + ": " + s.error + (s.at ? ". Showing data from " + new Date(s.at).toLocaleDateString("en-GB") + "." : ". No data yet.")));
      if (s?.truncated) warns.append(el("p", "warn", short(w) + ": too many tokens, the list is cut."));
    }
    if (!view.length) { list.replaceChildren(el("p", "muted", !loaded.length ? "No data yet: press Update." : emptyText(all.length, two, newAt))); return; }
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
      try {
        if (!stored) {
          info.textContent = "Loading…"; stored = await api();
          filter.view = lastCheck(stored.verdicts) ? "good" : "all";
        }
        render();
        // раз в месяц белый список пополняется сам, при открытии раздела; первую проверку запускают кнопкой
        const last = lastCheck(stored.verdicts);
        if (last && Date.now() - last >= RECHECK_MS && unchecked().length) await check();
      }
      catch (e) { info.textContent = "Failed to load: " + e.message; }
    },
  };
}
