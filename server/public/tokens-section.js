// Раздел Tokens на /admin/wallets: что помеченные кошельки держат в сети и что у них появилось. Читает сохранённое;
// в сеть ходит сервер — по расписанию или по кнопке обновления.
import { CATEGORIES, categoryColor } from "/labels-core.js";
import { tokenRows, withoutServices, junkTokens, viewRows, withMe, mePerson, rowValue, totalValue, smallPool, isAirdrop, NATIVE, freshness, lastCheck, fmtAmount, fmtUsd, fmtPct, DAY_MS } from "/tokens-core.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const short = (w) => w.slice(0, 6) + "…" + w.slice(-4);
const when = (t) => new Date(t).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const PAGE = 200; // строк за раз: у активных кошельков тысячи раздач
const EVERY = [[0, "Off"], [6, "Every 6 hours"], [12, "Every 12 hours"], [24, "Once a day"], [72, "Every 3 days"], [168, "Once a week"]];
const PERIODS = [[0, "All"], [1, "24 hours"], [7, "7 days"], [30, "30 days"]];
const POLL = 2000;
const MIN_KEY = "baleen.tokens.min", MAX_KEY = "baleen.tokens.maxcap";

/** Кнопка «скопировать адрес»: на секунду отвечает, получилось ли. */
function copyButton(text) {
  const b = el("button", "tok-cp", "⧉"); b.type = "button"; b.title = "Copy address " + text; b.setAttribute("aria-label", "Copy token address");
  b.addEventListener("click", async () => {
    // буфер может быть недоступен: тогда адрес в окне, откуда его копируют руками
    const ok = await Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => true, () => false);
    if (!ok) return void window.prompt("Copy the address", text);
    b.textContent = "copied";
    setTimeout(() => { b.textContent = "⧉"; }, 1200);
  });
  return b;
}

/** Картинка токена; без неё или если не загрузилась — буква в кружке. */
function icon(row, image) {
  const box = el("span", "tok-ic", [...(row.symbol || "?").replace(/^\$/, "")][0]?.toUpperCase() ?? "?");
  const src = row.site ? "/api/icon?key=" + encodeURIComponent(row.site) : image;
  if (src) {
    const img = el("img"); img.alt = ""; img.loading = "lazy"; img.referrerPolicy = "no-referrer"; img.src = src;
    img.addEventListener("error", () => img.remove());
    box.append(img);
  }
  return box;
}

/** «today», «yesterday», «5 days ago» по местным суткам. */
function ago(t) {
  const day = (x) => new Date(x).setHours(0, 0, 0, 0), n = Math.round((day(Date.now()) - day(t)) / DAY_MS);
  return n <= 0 ? "today" : n === 1 ? "yesterday" : n + " days ago";
}

/** people(labels) — те же «люди», что в разделе Labels; networks — { сеть: { name, explorer } }. */
export function makeTokensSection({ root, people, labels, networks }) {
  let stored = null, limit = PAGE, timer = 0;
  const filter = { cat: "", person: "", chain: "", view: "", days: 0, q: "", min: localStorage.getItem(MIN_KEY) || "", max: localStorage.getItem(MAX_KEY) || "" }, open = new Set();

  const sched = el("div", "tok-sched"), bar = el("div", "tok-bar"), periods = el("div", "chips"), total = el("p", "tok-total"), info = el("p", "muted"), warns = el("div"), list = el("div");
  info.setAttribute("role", "status");
  root.replaceChildren(sched, bar, periods, total, info, warns, list);

  async function api(body, query = "") {
    const r = await fetch("/api/admin/holdings" + query, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.status);
    return j;
  }
  /** Отправить и перерисовать; отказ — строкой над таблицей. */
  async function send(body) {
    try {
      const r = await api(body);
      Object.assign(stored, r.verdicts ? { verdicts: { ...stored.verdicts, ...r.verdicts } } : r);
      render();
    } catch (e) { render(); info.textContent = "Not saved: " + e.message + "."; }
  }

  /** Пока сервер обновляет, спрашиваем ход; по окончании забираем всё заново. */
  function watch() {
    clearTimeout(timer);
    if (!stored.job.running) return;
    timer = setTimeout(async () => {
      try {
        const s = await api(undefined, "?status=1");
        if (s.job.running) { Object.assign(stored, s); schedule(); } else {
          const first = !lastCheck(stored.verdicts);
          stored = await api();
          if (first && lastCheck(stored.verdicts)) filter.view = "good"; // первая проверка прошла: показываем белый список
          render();
        }
      } catch {} // сеть моргнула: спросим ещё раз
      watch();
    }, POLL);
  }

  /* ---------- расписание ---------- */

  function statusText() {
    const { job, schedule: s } = stored;
    if (job.running) {
      if (job.stage === "market") return "Checking the market " + job.done + " of " + job.total + "…";
      if (job.stage === "prices") return "Updating prices " + job.done + " of " + job.total + "…";
      if (job.stage === "drops") return "Checking how tokens arrived " + job.done + " of " + job.total + "…";
      if (job.stage === "dates") return "Reading first dates on Solana " + job.done + " of " + job.total + "…";
      return job.total ? "Updating " + Math.min(job.done + 1, job.total) + " of " + job.total + " wallets…" : "Starting…";
    }
    const last = s.last;
    const part = last && last.of > last.wallets + last.failed; // обновляли не всех
    const past = !last ? "No update yet" : "Last update " + when(last.at) + " · " + last.wallets + (part ? " of " + last.of : "") + (last.wallets === 1 && !part ? " wallet" : " wallets") +
      (last.failed ? ", failed " + last.failed : "") + (last.unanswered ? " · no market answer for " + last.unanswered : "") + (last.error ? " · stopped: " + last.error : "");
    return past + (s.every && s.nextRun ? " · next " + when(s.nextRun) : " · auto update is off");
  }

  function schedule() {
    const s = stored.schedule, hour = s.nextRun ? new Date(s.nextRun).getHours() : 7;
    const pick = (label, value, options) => {
      const x = el("select"); x.setAttribute("aria-label", label);
      for (const [v, t] of options) { const o = el("option", null, t); o.value = String(v); x.append(o); }
      x.value = String(value);
      return x;
    };
    const every = pick("Auto update", s.every, EVERY), at = pick("Time of day", hour, [...Array(24).keys()].map((h) => [h, String(h).padStart(2, "0") + ":00"]));
    const save = () => {
      const h = Number(every.value), d = new Date();
      if (h >= 24) { d.setHours(Number(at.value), 0, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); }
      send({ schedule: { every: h, nextRun: h ? (h >= 24 ? d.getTime() : Date.now() + h * 3600_000) : null } });
    };
    every.addEventListener("change", save); at.addEventListener("change", save);
    // кнопка следует фильтрам человека, типа и сети: без них обновляются все
    const narrowed = !!(filter.person || filter.chain || (filter.cat && filter.person !== "me"));
    const wallets = narrowed ? walletsOf(chosen()) : [...new Set([...walletsOf(withoutServices(people(labels()))), ...stored.mine])];
    const job = stored.job, count = wallets.length + (wallets.length === 1 ? " wallet" : " wallets");
    const go = el("button", "main", job.running ? (job.stage === "wallets" && job.total ? "Updating " + Math.min(job.done + 1, job.total) + " of " + job.total + "…" : "Updating…")
      : narrowed ? "Update " + count : "Update all (" + wallets.length + ")");
    go.type = "button"; go.disabled = job.running || !stored.configured || !wallets.length;
    go.addEventListener("click", async () => { go.disabled = true; await send(narrowed ? { run: true, wallets } : { run: true }); watch(); });
    const row = el("div", "tok-bar");
    row.append(el("span", null, "Auto update"), every, ...(s.every >= 24 ? [el("span", null, "at"), at] : []), el("span", "spacer"), go);
    const status = el("p", "muted", statusText()); status.setAttribute("role", "status");
    sched.replaceChildren(row, status);
  }

  /* ---------- отбор ---------- */

  /** Люди после фильтров по типу и человеку, у каждого — кошельки нужной сети. */
  function chosen() {
    // «Me» — только свои кошельки; в All people они не входят
    const list = filter.person === "me" ? (stored.mine.length ? [mePerson(stored.mine)] : [])
      : withoutServices(people(labels())).filter((p) => (!filter.cat || p.labels.some((l) => l.category === filter.cat)) && (!filter.person || p.key === filter.person));
    return list.map((p) => ({ ...p, labels: p.labels.filter((l) => !filter.chain || l.wallet.startsWith("0x") !== (filter.chain === "solana")) }))
      .filter((p) => p.labels.length);
  }
  const walletsOf = (ps) => [...new Set(ps.flatMap((p) => p.labels.map((l) => l.wallet)))];
  const from = (days) => (days ? Date.now() - days * DAY_MS : 0);

  const select = (label, key, options) => {
    const s = el("select"); s.setAttribute("aria-label", label);
    for (const [v, t] of options) { const o = el("option", null, t); o.value = v; s.append(o); }
    s.value = options.some(([v]) => v === filter[key]) ? filter[key] : "";
    filter[key] = s.value;
    s.addEventListener("change", () => { filter[key] = s.value; limit = PAGE; render(); });
    return s;
  };
  const chip = (text, pressed, click, disabled = false) => {
    const b = el("button", "chip", text); b.type = "button"; b.disabled = disabled; b.setAttribute("aria-pressed", String(pressed));
    b.addEventListener("click", click);
    return b;
  };

  function controls() {
    const all = withoutServices(people(labels()));
    const q = el("input"); q.type = "search"; q.placeholder = "Token or address"; q.setAttribute("aria-label", "Search tokens"); q.value = filter.q;
    q.addEventListener("input", () => { filter.q = q.value; limit = PAGE; table(); });
    const min = el("input", "tok-min"); min.type = "number"; min.min = "0"; min.step = "any"; min.inputMode = "decimal"; min.placeholder = "Min value, $";
    min.setAttribute("aria-label", "Minimum value in dollars"); min.title = "Hide tokens worth less, and tokens without a price."; min.value = Number(filter.min) > 0 ? filter.min : "";
    min.addEventListener("input", () => { filter.min = min.value; localStorage.setItem(MIN_KEY, filter.min); limit = PAGE; table(); });
    const max = el("input", "tok-min"); max.type = "number"; max.min = "0"; max.step = "any"; max.inputMode = "decimal"; max.placeholder = "Max cap, $";
    max.setAttribute("aria-label", "Maximum market cap in dollars"); max.title = "Hide tokens with a bigger market cap, and tokens with no known cap."; max.value = Number(filter.max) > 0 ? filter.max : "";
    max.addEventListener("input", () => { filter.max = max.value; localStorage.setItem(MAX_KEY, filter.max); limit = PAGE; table(); });
    bar.replaceChildren(
      select("View", "view", [["good", "White list"], ["all", "All tokens"], ["junk", "All tokens + junk"]]),
      select("Type", "cat", [["", "All types"], ...CATEGORIES.filter(([k]) => all.some((p) => p.labels.some((l) => l.category === k)))]),
      select("Person", "person", [["", "All people"], ["me", "Me (My wallets)"], ...all.map((p) => [p.key, p.labels[0].name]).sort((a, b) => a[1].localeCompare(b[1]))]),
      select("Network", "chain", [["", "All networks"], ...Object.entries(networks).map(([k, n]) => [k, n.name])]),
      min, max, q);
    bar.querySelector('select[aria-label="Type"]').disabled = filter.person === "me";
  }

  /** Держатели одного токена: человек, кошелёк со ссылкой на обозреватель, остаток и доля; ручная отметка белого списка. */
  function holdersOf(row) {
    const t = el("table", "sub"), head = el("tr"), since = from(filter.days || 30);
    for (const [text, cls] of [["Who holds"], ["Wallet"], ["Balance", "num"], ["% supply", "num"]]) head.append(el("th", cls, text));
    t.append(head);
    for (const h of row.holders) {
      const tr = el("tr"), who = el("td"), dot = el("span", "dot"), wallet = el("td"), a = el("a", null, short(h.wallet) + " ↗");
      dot.style.background = categoryColor(h.category);
      who.append(dot, h.name);
      if (h.first >= since) who.append(el("span", "badge", "new " + ago(h.first)));
      if (h.drop) who.append(el("span", "badge quiet", "airdrop"));
      a.href = networks[row.chain].explorer + h.wallet; a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; a.title = h.wallet;
      wallet.append(a);
      tr.append(who, wallet, el("td", "num", fmtAmount(h.amount)), el("td", "num", fmtPct(h.pct)));
      t.append(tr);
    }
    if (row.token === NATIVE) return t; // у монеты сети нет адреса и списка
    const box = el("div"), ca = el("div", "tok-ca"), links = el("div", "tok-links");
    ca.append(el("span", null, "CA " + row.token), copyButton(row.token));
    const out = (text, href) => { const a = el("a", null, text); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; links.append(a); };
    out("DexScreener ↗", "https://dexscreener.com/" + row.chain + "/" + encodeURIComponent(row.token));
    out("Explorer ↗", networks[row.chain].explorer + row.token);
    if (row.site) { const bay = el("a", null, "Bay →"); bay.href = "/bay/" + encodeURIComponent(row.site); links.append(bay); }
    if (!row.site) {
      const add = el("a", null, "Add to Baleen →"); add.href = "/admin?ca=" + encodeURIComponent(row.token) + (row.chain === "solana" ? "" : "&chain=" + row.chain);
      links.append(add);
    }
    box.append(ca, links, t);
    if (row.site) return box;
    const listed = !!stored.verdicts[row.chain + "|" + row.token]?.good && !isAirdrop(row, stored.verdicts), b = el("button", null, listed ? "Remove from white list" : "Add to white list");
    b.type = "button"; b.addEventListener("click", () => send({ mark: { chain: row.chain, token: row.token, good: !listed } }));
    box.append(b);
    return box;
  }

  function emptyText() {
    if (filter.person === "me" && !stored.mine.length) return "Add your addresses on the My wallets page, then update them.";
    if (filter.days) return "Nothing new in this period.";
    if (filter.view === "good") return lastCheck(stored.verdicts) ? "No token from the white list here." : "The white list is empty: update the wallets.";
    return "Nothing found.";
  }

  function table() {
    const ps = chosen(), ws = walletsOf(ps), everyone = withoutServices(people(labels()));
    const me = filter.person === "me";
    const junk = junkTokens(me ? withMe(everyone, stored.mine) : everyone, stored.wallets, stored.sites);
    const all = tokenRows(ps, stored.wallets, stored.sites, filter);
    const rule = { view: filter.view === "good" ? "good" : "all", verdicts: stored.verdicts, junk, hide: filter.view !== "junk", min: Number(filter.min) || 0, max: Number(filter.max) || 0 };
    periods.replaceChildren(...PERIODS.map(([days, name]) => chip(days ? name + " (" + viewRows(all, { ...rule, from: from(days) }).length + ")" : name,
      filter.days === days, () => { filter.days = days; limit = PAGE; render(); })));

    const view = viewRows(all, { ...rule, from: from(filter.days) });
    const unpriced = viewRows(all, { ...rule, min: 0, max: 0, from: from(filter.days) }).length, afterMin = viewRows(all, { ...rule, max: 0, from: from(filter.days) }).length;
    const cheap = unpriced - afterMin, big = afterMin - view.length;
    const loaded = ws.filter((w) => stored.wallets[w]?.at), times = loaded.map((w) => stored.wallets[w].at);
    const skipped = me ? 0 : walletsOf(people(labels())).length - walletsOf(everyone).length;
    info.textContent = view.length + (view.length === 1 ? " token · " : " tokens · ") + loaded.length + " of " + ws.length + " wallets loaded" +
      (filter.view === "all" && all.length > unpriced && !filter.days ? " · " + (all.length - unpriced) + " junk hidden" : "") +
      (cheap ? " · " + cheap + " below $" + Number(filter.min).toLocaleString("en-US") + " or without price hidden" : "") +
      (big ? " · " + big + " above $" + Number(filter.max).toLocaleString("en-US") + " cap or without cap hidden" : "") +
      (skipped ? " · " + skipped + " exchange or service not counted" : "") + (times.length ? " · oldest data " + when(Math.min(...times)) : "");
    const money = (v) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const { sum, unpriced: noPrice } = totalValue(view, stored.verdicts);
    total.textContent = view.length ? "Total " + money(sum) : "";
    if (view.length && noPrice) info.textContent += " · " + noPrice + " without price not in total";
    const drops = filter.view === "good" ? all.filter((r) => isAirdrop(r, stored.verdicts) && stored.verdicts[r.chain + "|" + r.token]?.good).length : 0;
    if (drops) info.textContent += " · " + drops + (drops === 1 ? " airdrop hidden" : " airdrops hidden");
    warns.replaceChildren();
    if (!stored.configured) warns.append(el("p", "warn", "The Alchemy key is not set on the server: balances cannot be updated."));
    for (const w of ws) {
      const s = stored.wallets[w];
      if (s?.error) warns.append(el("p", "warn", short(w) + ": " + s.error + (s.at ? ". Showing data from " + new Date(s.at).toLocaleDateString("en-GB") + "." : ". No data yet.")));
      if (s?.truncated) warns.append(el("p", "warn", short(w) + ": too many tokens, the list is cut."));
    }
    if (!view.length) { list.replaceChildren(el("p", "muted", !loaded.length ? "No data yet: update the wallets." : emptyText())); return; }

    const t = el("table", "tbl tok-tbl"), cols = el("colgroup"), head = el("tr");
    for (const w of ["36%", "9%", "15%", "13%", "13%", "14%"]) { const c = el("col"); c.style.width = w; cols.append(c); }
    for (const [text, cls] of [["Token"], ["People", "num"], ["Balance", "num"], ["Value", "num"], ["Market cap", "num"], ["Appeared", "num"]]) head.append(el("th", cls, text));
    const thead = el("thead"), body = el("tbody"); thead.append(head); t.append(cols, thead, body);
    const since = from(filter.days || 30);
    for (const row of view.slice(0, limit)) {
      const tr = el("tr", "tok-row"), name = el("td", "tok-name"), id = row.chain + "|" + row.token, b = el("button", "tok-btn"), f = freshness(row, since);
      b.type = "button"; b.setAttribute("aria-expanded", String(open.has(id))); b.title = row.token === NATIVE ? row.name + " — network coin" : row.token;
      b.append(el("span", null, open.has(id) ? "▾" : "▸"), icon(row, stored.verdicts[id]?.image), el("strong", null, row.symbol || short(row.token)), el("span", "muted", networks[row.chain].name));
      b.addEventListener("click", () => { if (open.has(id)) open.delete(id); else open.add(id); table(); });
      name.append(b);
      if (row.token !== NATIVE) name.append(copyButton(row.token));
      // New — токена раньше не было ни у кого; +N — взяли ещё N человек
      if (f.added) name.append(el("span", "badge", f.added === row.people ? "New" : "+" + f.added + (f.added === 1 ? " person" : " people")));
      if (filter.view === "good" && !row.site && !stored.verdicts[id]?.good && row.token !== NATIVE) name.append(el("span", "badge quiet", "no pool"));
      if (isAirdrop(row, stored.verdicts)) name.append(el("span", "badge quiet", "airdrop"));
      if (row.site) { const a = el("a", null, "Bay →"); a.href = "/bay/" + encodeURIComponent(row.site); name.append(a); }
      const balance = el("td", "num tok-bal", fmtAmount(row.amount)), value = rowValue(row, stored.verdicts);
      if (row.pct != null) balance.append(el("div", "muted", fmtPct(row.pct) + " supply"));
      const worth = el("td", "num tok-val", value == null ? "—" : fmtUsd(value));
      if (value != null && value < 1) worth.title = "$" + fmtAmount(value);
      if (value != null && smallPool(row, stored.verdicts)) worth.append(el("div", "muted", "small pool"));
      const cap = stored.verdicts[id]?.cap;
      // на телефоне колонки людей, остатка и капитализации скрыты: то же — второй линией под названием
      name.append(el("span", "tok-meta", [networks[row.chain].name, fmtAmount(row.amount), ...(row.pct == null ? [] : [fmtPct(row.pct)]), ...(row.people > 1 ? [row.people + " people"] : []), ...(cap > 0 ? ["cap " + fmtUsd(cap)] : [])].join(" · ")));
      tr.append(name, el("td", "num tok-people", String(row.people)), balance, worth, el("td", "num tok-cap", cap > 0 ? fmtUsd(cap) : "—"), el("td", "num tok-when", f.at ? ago(f.at) : "—"));
      tr.addEventListener("click", (e) => { if (!e.target.closest("a, button")) b.click(); });
      body.append(tr);
      if (open.has(id)) { const dt = el("tr", "dt"), td = el("td"); td.colSpan = 6; td.append(holdersOf(row)); dt.append(td); body.append(dt); }
    }
    const foot = el("tr", "tok-foot"), label = el("td", null, "Total"); label.colSpan = 3;
    foot.append(label, el("td", "num tok-val", money(sum)), el("td"), el("td"));
    body.append(foot);
    list.replaceChildren(t);
    if (view.length > limit) {
      const more = el("button", "more", "Show more (" + (view.length - limit) + ")"); more.type = "button";
      more.addEventListener("click", () => { limit += PAGE; table(); });
      list.append(more);
    }
  }

  function render() { schedule(); controls(); table(); }

  return {
    async show() {
      try {
        if (!stored) {
          info.textContent = "Loading…"; stored = await api();
          filter.view = lastCheck(stored.verdicts) ? "good" : "all";
        }
        render(); watch();
      }
      catch (e) { info.textContent = "Failed to load: " + e.message; }
    },
  };
}
