/* Главная /sea: тепловая карта китов по /api/heat. Размер плитки — капитализация. Цвет — изменение за период (1 ч … неделя):
   числа китов, их доли эмиссии (п.п.) или медианы их входа. Зелёный — выросло, красный — упало, серый — без изменений.
   Клик по плитке открывает Залив токена. */
(function () {
  "use strict";
  var CHAINS = { robinhood: "Robinhood", solana: "Solana", elysium: "Elysium" };
  var ORDER = ["robinhood", "solana", "elysium"];
  var $ = function (id) { return document.getElementById(id); };
  var mapEl = $("map"), msg = $("msg");
  var DATA = [], STOPPED = [], META = null, STAMP = 0;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function mix(a, b, t) { return [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * t); }); }
  function step(t) { return Math.round(Math.min(1, Math.max(0, t)) * 5) / 5; }
  function usd(v) { return v == null ? "—" : v < 0.01 ? "$" + v.toPrecision(2) : v < 100 ? "$" + v.toFixed(v < 1 ? 4 : 2) : "$" + Math.round(v).toLocaleString("en-US"); }

  /* пастельные цвета макета: текст на плитках всегда тёмный */
  var GRAY = [232, 237, 239], RED = [217, 162, 162], GREEN = [157, 201, 170];
  /* доллары коротко и со знаком: +$48.2K, −$3.1M */
  function money(v) { var a = Math.abs(v); return (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + (a >= 1e6 ? (a / 1e6).toFixed(1) + "M" : a >= 1e3 ? (a / 1e3).toFixed(1) + "K" : a.toFixed(0)); }
  /* на сколько изменился P/L китов за выбранный период: { realized, unrealized } или null */
  function plChange(r) { return (r.pl && r.pl.change && r.pl.change[st.p]) || null; }
  /* общий P/L нынешних китов в долларах, null — цены нет */
  function plTotal(r) { var n = r.pl && r.pl.now; return n ? n.realized + n.unrealized : null; }
  /* токен моложе выбранного периода: возраст значком («6d», «5h»), иначе пусто */
  function youngAge(r) {
    if (!r.born) return "";
    var h = (STAMP - r.born) / 3600000;
    return h >= st.p ? "" : h >= 24 ? Math.floor(h / 24) + "d" : Math.max(1, Math.floor(h)) + "h";
  }
  function periodName() { return PERIODS.filter(function (p) { return p[0] === st.p; })[0][1]; }
  function diverge(v, max, neg, pos, dead) {
    var a = Math.abs(v);
    if (a < dead) return GRAY;
    return mix(GRAY, v < 0 ? neg : pos, Math.max(0.4, step((a - dead) / (max - dead))));
  }

  /* Цвет только красный и зелёный: китов прибавилось или убавилось; серый — без изменений. Размер плитки — капитализация. */
  var PERIODS = [[1, "1h"], [3, "3h"], [6, "6h"], [24, "24h"], [168, "1w"]];
  function mv(r) { return (r.moves && r.moves[st.p]) || null; }
  function net(r) { var m = mv(r); return m ? m[0] - m[1] : 0; }
  function whalesText(n) { return n + (n === 1 ? " whale" : " whales"); }
  function signed(v, d, unit) { return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + unit; }
  /* изменение медианы входа китов за период, доля: null, если на начало или на конец китов с известным входом нет */
  function medChange(r) { var m = mv(r); return m && m[3] > 0 && m[4] > 0 ? m[4] / m[3] - 1 : null; }
  /* параметр карты: что значит цвет и что написано на плитке (main — крупно, sub — мелко) */
  var PARAM = {
    p: { name: "Whales' P/L", short: "P/L", lo: "P/L fell", hi: "P/L grew",
      /* сила цвета — изменение в долях капитализации */
      color: function (r) { var c = plChange(r); return c ? diverge((c.realized + c.unrealized) / r.cap * 100, 5, RED, GREEN, 0.05) : GRAY; },
      /* крупно — изменение за выбранный период: то же, что цвет и переключатель; у токена моложе периода это всё нынешнее P/L */
      main: function (r) { var c = plChange(r), n = plTotal(r); if (!c) return "—"; if (c.young) return n == null ? "—" : money(n); return money(c.realized + c.unrealized); },
      /* приписка к крупному числу: за какой срок оно */
      unit: function (r) { var c = plChange(r); return c && !c.young ? periodName() : ""; },
      /* мелко — общий итог нынешних китов, всегда подписанный словом total */
      sub: function (r, w) {
        var c = plChange(r), n = plTotal(r), total = n == null ? "" : (w >= 130 ? "total P/L " : "total ") + money(n);
        if (!c) return [periodName() + ": no data", total];
        if (c.young) return "since launch"; /* общий итог уже написан крупно */
        return total;
      },
      /* разбивка изменения — в подсказке и только когда обе части не нулевые: одна часть повторяла бы крупное число */
      hint: function (r) { var c = plChange(r); return c && !c.young && c.realized && c.unrealized ? "Realized " + money(c.realized) + " · Δ unrealized " + money(c.unrealized) : ""; } },
    w: { name: "Whale count", short: "Count", lo: "fewer whales", hi: "more whales",
      color: function (r) { return diverge(net(r), 3, RED, GREEN, 0.5); },
      main: function (r) { var v = net(r); return v ? signed(v, 0, "") + (Math.abs(v) === 1 ? " whale" : " whales") : whalesText(r.whales); },
      sub: function (r) { return net(r) ? whalesText(r.whales) + " now" : ""; } },
    s: { name: "Whales' share", short: "Share", lo: "share fell", hi: "share grew",
      color: function (r) { var m = mv(r); return m ? diverge(m[2], 3, RED, GREEN, 0.05) : GRAY; },
      main: function (r) { var m = mv(r); return m && Math.abs(m[2]) >= 0.05 ? signed(m[2], 1, "%") : r.share.toFixed(0) + "%"; },
      sub: function (r) { var m = mv(r); return m && Math.abs(m[2]) >= 0.05 ? r.share.toFixed(0) + "% of supply" : ""; } },
    m: { name: "Whale median entry", short: "Median", lo: "median fell", hi: "median grew",
      color: function (r) { var c = medChange(r); return c == null ? GRAY : diverge(c, 0.5, RED, GREEN, 0.01); },
      main: function (r) { return r.median == null ? "—" : usd(r.median); },
      sub: function (r) { var c = medChange(r); return c == null ? "" : signed(c * 100, 0, "%"); } }
  };
  /* строка над картой: что написано на плитке — [крупное число, остальное]; {p} — выбранный период */
  var CAPTION = {
    p: ["how the whales' P/L changed in the last {p}", "“total” is their P/L now."],
    w: ["whales gained or lost in the last {p}", "With no change, the number of whales now."],
    s: ["change in the whales' share of supply in the last {p}", "With no change, their share now."],
    m: ["the whales' median entry price", "A percentage, on larger tiles, is its change in the last {p}."]
  };
  function caption() {
    var box = $("mapCap"), c = CAPTION[st.k], p = periodName();
    box.textContent = "Big number: ";
    box.appendChild(el("b", null, c[0].replace("{p}", p)));
    box.appendChild(document.createTextNode(". " + c[1].replace("{p}", p) + " Whales hold 1%+ of supply. A tile opens the token's bay."));
  }
  var RAMP = "linear-gradient(90deg,rgb(217,162,162),rgb(232,237,239),rgb(157,201,170))";
  /* сеть на карте: все вместе, все по блокам или одна отдельно; выбор хранится в адресе (?chain=solana, ?chain=split) */
  var VIEW = { all: "All chains", split: "Split by chain" };
  function viewName(k) { return VIEW[k] || CHAINS[k]; }
  function onlyChain() { return CHAINS.hasOwnProperty(st.c) ? st.c : ""; }
  /* вошедшему: все токены, только свои позиции или избранное вместе с позициями; выбор личный, поэтому в браузере, а не в адресе.
     ME — { held: {ключ: …}, favs: {ключ: true} }, пока не вошли или данные не пришли — null */
  var MINE = [["all", "All"], ["pos", "Positions"], ["watch", "Watching"]], MINE_LS = "bln-map-mine", ME = null;
  /* прошлые позиции, избранное и числа на кнопках запоминаются в браузере: переключатель стоит на месте с первого кадра
     (его рисует и скрипт в sea-heat.html), а свежий ответ обновляет тихо. «Смотреть как» не запоминается и чужим не подменяется */
  var ME_LS = "bln-map-me", KEPT = null;
  function viewing() { try { return !!sessionStorage.getItem("bln-view-as"); } catch (e) { return false; } }
  function keys(list) { var o = {}; list.forEach(function (k) { o[k] = true; }); return o; }
  function recall() {
    try {
      KEPT = viewing() ? null : JSON.parse(localStorage.getItem(ME_LS));
      return KEPT ? { held: keys(KEPT.held), favs: keys(KEPT.favs) } : null;
    } catch (e) { return (KEPT = null); }
  }
  function remember(n) {
    if (viewing()) return;
    KEPT = { held: Object.keys(ME.held), favs: Object.keys(ME.favs), n: n };
    try { localStorage.setItem(ME_LS, JSON.stringify(KEPT)); } catch (e) { /* без запоминания */ }
  }
  function forget() { KEPT = null; try { localStorage.removeItem(ME_LS); } catch (e) { /* ничего */ } }
  function mineMode() { return ME ? st.m : "all"; }
  function held(r) { return !!ME && ME.held.hasOwnProperty(r.key); }
  function inMine(r, m) { return m === "all" || held(r) || (m === "watch" && ME.favs.hasOwnProperty(r.key)); }
  function inChain(r) { var c = onlyChain(); return !c || r.chain === c; }
  function inView(r) { return inChain(r) && inMine(r, mineMode()); }
  /* размер плитки: по умолчанию корень из капитализации (иначе один крупный токен занимает полкарты, а мелкие не видны), либо сама капитализация, либо все плитки равны */
  var SIZE = { sqrt: "Market cap, square root", cap: "Market cap", eq: "Equal tiles" };
  var SIZEV = { sqrt: function (r) { return Math.sqrt(r.cap); }, cap: function (r) { return r.cap; }, eq: function () { return 1; } };
  var st = { c: "all", m: "all", p: 1, k: "p", z: "sqrt" };
  var wanted = new URLSearchParams(location.search).get("chain");
  if (wanted === "split" || CHAINS.hasOwnProperty(wanted)) st.c = wanted;
  function saveView() {
    var u = new URL(location.href);
    if (st.c === "all") u.searchParams.delete("chain"); else u.searchParams.set("chain", st.c);
    history.replaceState(null, "", u);
  }
  try { var was = localStorage.getItem(MINE_LS); if (was === "pos" || was === "watch") st.m = was; } catch (e) { /* без запоминания */ }

  /* squarified treemap */
  function worst(row, side) {
    var s = 0, mx = 0, mn = Infinity;
    row.forEach(function (r) { s += r.a; mx = Math.max(mx, r.a); mn = Math.min(mn, r.a); });
    return Math.max(side * side * mx / (s * s), s * s / (side * side * mn));
  }
  function squarify(items, x, y, w, h, out) {
    if (!items.length || w <= 0 || h <= 0) return;
    var tot = 0; items.forEach(function (i) { tot += i.v; });
    var k = w * h / tot, a = items.map(function (i) { return { it: i, a: i.v * k }; }).sort(function (p, q) { return q.a - p.a; }), row = [], i = 0;
    function place() {
      var s = 0; row.forEach(function (r) { s += r.a; });
      if (w >= h) { var cw = s / h, cy = y; row.forEach(function (r) { var rh = r.a / cw; out.push({ it: r.it, x: x, y: cy, w: cw, h: rh }); cy += rh; }); x += cw; w -= cw; }
      else { var rh2 = s / w, cx = x; row.forEach(function (r) { var rw = r.a / rh2; out.push({ it: r.it, x: cx, y: y, w: rw, h: rh2 }); cx += rw; }); y += rh2; h -= rh2; }
      row = [];
    }
    while (i < a.length) {
      var side = Math.min(w, h), nr = row.concat([a[i]]);
      if (!row.length || worst(nr, side) <= worst(row, side)) { row = nr; i++; } else place();
    }
    if (row.length) place();
  }

  function avatar(r, px) {
    var a = el("div", "av"); a.style.width = a.style.height = px + "px"; a.style.fontSize = Math.round(px * 0.42) + "px";
    a.style.background = "#7b8794"; a.textContent = (r.symbol || "?")[0];
    var img = new Image(); img.alt = ""; img.decoding = "async";
    img.onload = function () { a.textContent = ""; a.appendChild(img); };
    img.src = "/api/icon?key=" + encodeURIComponent(r.key);
    return a;
  }
  /* плитка как в макете: сверху значок, тикер и сеть, посередине крупное значение, внизу подробности; на мелкой — значок и тикер по центру */
  function tile(o) {
    var r = o.it.r, par = PARAM[st.k], col = par.color(r), w = o.w - 4, h = o.h - 4, m = Math.min(w, h), small = m < 58;
    var d = el("a", "t" + (small ? " mini" : "") + (r.stale ? " old" : "") + (st.k === "p" && !plChange(r) ? " nd" : "")); /* нет данных — не то же, что без изменений: штриховка */
    d.href = "/bay/" + encodeURIComponent(r.key);
    d.style.cssText = "left:" + (o.x + 2) + "px;top:" + (o.y + 2) + "px;width:" + w + "px;height:" + h + "px;background-color:rgb(" + col.join(",") + ")";
    if (small) {
      /* тикер ужат по ширине плитки; значок только если помещается над ним */
      var av = Math.max(0, Math.min(28, m * 0.45)), tf = Math.min(11, (w - 4) / (r.symbol.length * 0.62));
      if (tf >= 6 && h >= tf * 1.3 + 4) {
        if (av >= 12 && h >= av + tf * 1.3 + 8) d.appendChild(avatar(r, av));
        var tk = el("div", "nm", r.symbol); tk.style.fontSize = tf + "px"; d.appendChild(tk);
      } else if (m >= 16) d.appendChild(avatar(r, Math.min(av || 12, m - 4)));
    } else {
      var pad = m < 90 ? 6 : 10, inner = w - pad * 2, fs = Math.max(11, Math.min(15, m * 0.1)), ss = Math.max(10, Math.min(12, m * 0.09));
      var ic = Math.round(Math.max(16, Math.min(28, m * 0.2))), stacked = inner < 96;
      d.style.padding = pad + "px";
      var head = el("div", "hd" + (stacked ? " col" : ""));
      head.appendChild(avatar(r, ic));
      var n = el("div", "nm", r.symbol); n.style.fontSize = fs + "px";
      var age = youngAge(r), badge = age ? 30 : 0;
      if (!onlyChain() && inner >= (r.symbol.length + r.chain.length) * fs * 0.62 + ic + 8 + badge) n.appendChild(el("small", null, " " + (CHAINS[r.chain] || r.chain)));
      head.appendChild(n); if (age) head.appendChild(el("span", "age", age)); d.appendChild(head);
      var main = par.main(r), unit = par.unit ? par.unit(r) : "", vf = Math.max(9, Math.min(30, m * 0.19, inner / ((main.length + unit.length * 0.6) * 0.6)));
      var vl = el("div", "vl", main); vl.style.fontSize = vf + "px"; if (unit) vl.appendChild(el("small", null, " " + unit)); d.appendChild(vl);
      /* строки под значением — сколько помещается по высоте; первая важнее остальных, разбивка показывается только целиком */
      var headH = stacked ? ic + fs * 1.2 : Math.max(ic, fs * 1.2);
      var room = Math.max(0, Math.floor((h - pad * 2 - headH - vf * 1.2 - 4) / (ss * 1.3)));
      var lines = [].concat(st.k === "p" || m >= 84 ? par.sub(r, w) : "").filter(Boolean); /* у остальных параметров вторая строка только на крупных плитках */
      var foot = el("div", "ft"); foot.style.fontSize = Math.max(8.5, Math.min(ss, inner / ((lines[0] || "").length * 0.55 || 1))) + "px"; /* на узкой плитке строка изменения ужимается, а не обрезается */
      lines.slice(0, lines.length > room ? Math.min(room, 1) : room).forEach(function (line) { foot.appendChild(el("div", null, line)); });
      d.appendChild(foot);
    }
    /* всё нужное читается с самой плитки; подсказка только у P/L, где есть разбивка; для чтения с экрана у плитки есть название */
    var hint = par.hint && par.hint(r); if (hint) d.title = hint;
    d.setAttribute("aria-label", r.symbol + ", " + (CHAINS[r.chain] || r.chain) + (youngAge(r) ? ", launched " + youngAge(r) + " ago" : ""));
    mapEl.appendChild(d);
    fitFoot(d);
  }
  /* оценка ширины по числу букв приблизительна: не влезшую подпись ужимаем по факту, а если и так не влезает — убираем, чем показывать обрубок */
  function fitFoot(d) {
    var f = d.querySelector(".ft");
    if (!f) return;
    function cut() { return [].some.call(f.children, function (c) { return c.scrollWidth > f.clientWidth; }); }
    for (var s = parseFloat(f.style.fontSize); cut() && s > 7.5; ) f.style.fontSize = (s -= 0.5) + "px";
    if (cut()) f.remove();
  }

  function draw() {
    var only = onlyChain(), list = DATA.filter(function (r) { return r.cap > 0 && inView(r); });
    /* после отбора токенов мало — карта ниже, чтобы плитка не растягивалась на весь экран */
    mapEl.className = (!only && mineMode() === "all") || !DATA.length ? "" : !list.length ? "none" : list.length === 1 ? "one" : list.length <= 5 ? "few" : "";
    var W = mapEl.clientWidth, H = mapEl.clientHeight, out = [];
    mapEl.textContent = "";
    /* порядок по капитализации нужен и при равных плитках: они идут от крупного токена к мелкому */
    var items = list.sort(function (a, b) { return b.cap - a.cap; }).map(function (r) { return { r: r, v: SIZEV[st.z](r) }; });
    if (st.c !== "split") { squarify(items, 0, 0, W, H, out); out.forEach(tile); }
    else {
      var gs = ORDER.map(function (c) { var list = items.filter(function (i) { return i.r.chain === c; }); return { c: c, items: list, v: list.reduce(function (s, i) { return s + i.v; }, 0) }; }).filter(function (g) { return g.items.length; }), go = [];
      squarify(gs, 0, 0, W, H, go);
      go.forEach(function (g) {
        var l = el("div", "gl", CHAINS[g.it.c]); l.style.left = g.x + "px"; l.style.top = g.y + "px"; mapEl.appendChild(l);
        var o2 = []; squarify(g.it.items, g.x, g.y + 20, g.w, g.h - 20, o2); o2.forEach(tile);
      });
    }
    $("ramp").style.background = RAMP; $("lgL").textContent = PARAM[st.k].lo; $("lgR").textContent = PARAM[st.k].hi;
    $("vG").textContent = viewName(st.c); $("vZ").textContent = SIZE[st.z];
    caption();
    var noPrice = DATA.filter(inView).length - items.length, notes = [];
    var mode = mineMode(), where = only ? " on " + CHAINS[only] : "";
    if (DATA.length && mode !== "all" && !list.length) notes.push(mode === "pos" ? "No open positions" + where + " in tokens on the map." : "Nothing to watch" + where + " on the map yet. Star a token on its page to add it.");
    else if (DATA.length && only && mode === "all") notes.push("On " + CHAINS[only] + ": " + items.length + " on the map, " + STOPPED.filter(inView).length + " stopped.");
    if (noPrice) notes.push(noPrice + " token" + (noPrice > 1 ? "s" : "") + " without a price are not on the map.");
    msg.textContent = notes.join(" ");
  }

  function closeAll() { ["mG", "mZ"].forEach(function (i) { $(i).classList.remove("open"); }); }
  function menu(id, btn, key, groups) {
    var box = $(id); box.textContent = "";
    groups.forEach(function (g, gi) {
      if (gi) box.appendChild(el("hr"));
      if (g.h) box.appendChild(el("div", "h", g.h));
      g.items.forEach(function (it) {
        var o = el("div", "o" + (st[key] === it[0] ? " on" : ""), it[1]); o.setAttribute("role", "option");
        if (it[2] != null) o.appendChild(el("span", "c", String(it[2])));
        o.onclick = function (e) { e.stopPropagation(); st[key] = it[0]; closeAll(); if (key === "c") { saveView(); book(); } build(); draw(); };
        box.appendChild(o);
      });
    });
    $(btn).onclick = function (e) { e.stopPropagation(); var was = box.classList.contains("open"); closeAll(); if (!was) box.classList.add("open"); };
  }
  function build() {
    var priced = DATA.filter(function (r) { return r.cap > 0 && inMine(r, mineMode()); });
    function count(c) { return !META ? null : priced.filter(function (r) { return !c || r.chain === c; }).length; }
    menu("mG", "bG", "c", [
      { items: [["all", VIEW.all, count()], ["split", VIEW.split]] },
      { items: ORDER.map(function (c) { return [c, CHAINS[c], count(c)]; }) }
    ]);
    menu("mZ", "bZ", "z", [{ items: Object.keys(SIZE).map(function (k) { return [k, SIZE[k]]; }) }]);
    var par = $("par"); par.textContent = "";
    Object.keys(PARAM).forEach(function (k) {
      /* на узком экране вместо полной подписи короткая (heat.css, .f и .s): три полные в ряд не помещаются */
      var b = el("button", k === st.k ? "on" : ""); b.type = "button"; b.setAttribute("aria-label", PARAM[k].name);
      b.appendChild(el("span", "f", PARAM[k].name)); b.appendChild(el("span", "s", PARAM[k].short));
      b.onclick = function () { st.k = k; build(); draw(); };
      par.appendChild(b);
    });
    var mine = $("mine"); mine.textContent = ""; mine.hidden = !ME;
    pin.classList.toggle("full", !!ME);
    var counts = [];
    if (ME) MINE.forEach(function (m, i) {
      var n = META ? DATA.filter(function (r) { return r.cap > 0 && inChain(r) && inMine(r, m[0]); }).length : KEPT && KEPT.n[i];
      counts.push(n);
      var b = el("button", m[0] === st.m ? "on" : "", m[1] + (n == null ? "" : " \u00b7 " + n)); b.type = "button"; b.setAttribute("aria-pressed", String(m[0] === st.m));
      b.onclick = function () {
        st.m = m[0];
        try { localStorage.setItem(MINE_LS, st.m); } catch (e) { /* без запоминания */ }
        build(); if (META) book(); draw();
      };
      mine.appendChild(b);
    });
    if (ME && META) remember(counts);
    var per = $("per"); per.textContent = "";
    PERIODS.forEach(function (p) {
      var b = el("button", p[0] === st.p ? "on" : "", p[1]); b.type = "button";
      b.onclick = function () { st.p = p[0]; build(); draw(); };
      per.appendChild(b);
    });
  }

  function funnel() {
    var f = $("fun"); f.textContent = "";
    [["In the system", META.all], ["On the map", META.onMap], ["Stopped", META.stopped]].forEach(function (x) {
      var d = el("div", "fs"); d.appendChild(el("div", "k", x[0])); d.appendChild(el("div", "n", String(x[1]))); f.appendChild(d);
    });
    book();
    $("stamp").textContent = "Live figures · updated " + new Date(STAMP).toLocaleTimeString();
  }

  /* список остановленных — по тому же отбору; свои позиции помечены, чтобы не казались пропавшими */
  function book() {
    var b = $("book"), list = STOPPED.filter(inView), only = onlyChain();
    b.textContent = "";
    list.forEach(function (r) {
      var a = el("a", null, r.symbol); a.href = "/bay/" + encodeURIComponent(r.key); a.appendChild(el("small", null, CHAINS[r.chain] || r.chain)); if (held(r)) a.appendChild(el("em", null, "your position")); b.appendChild(a);
    });
    $("stoppedNote").textContent = !META ? "" : list.length ? "Tokens we no longer update." : mineMode() !== "all" ? "None of yours is stopped." : only ? "Nothing stopped on " + CHAINS[only] + "." : "Nothing stopped yet.";
  }

  /* Ocean Pulse: до трёх событий китов за сутки, карточка ведёт в Залив токена. Выводы о сделках — только там, где были сделки. */
  var EVENT = {
    profit: { name: "Profit taking", unit: "gross, from sales", other: "losses " },
    loss: { name: "Realized loss", unit: "gross, from sales", other: "gains " },
    accumulation: { name: "Accumulation", unit: "of supply, bought" },
    distribution: { name: "Distribution", unit: "of supply, sold" },
    unrealized: { name: "Unrealized P/L", unit: "unrealized change" }
  };
  /* доказательство карточки: кошельки, из которых сложилось число; сверху внёсшие больше всех */
  var PROOF_FIRST = 10;
  function pct(v, d) { return signed(v, d, "%"); }
  function proof(e, hours) {
    var box = $("proof"), k = EVENT[e.type], share = e.type === "accumulation" || e.type === "distribution", money_ = e.type === "profit" || e.type === "loss";
    var last = share ? "Bought / sold " + hours + "h" : money_ ? "Realized " + hours + "h" : "Unrealized change " + hours + "h";
    box.textContent = "";
    var head = el("div", "ph-head"), title = el("h3", null, e.symbol + " · " + k.name + " · " + hours + "h"); title.id = "proofTitle";
    var x = el("button", "ph-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.onclick = function () { box.close(); };
    head.appendChild(title); head.appendChild(el("b", e.value > 0 ? "up" : "down", share ? pct(e.value, 1) : money(e.value))); head.appendChild(x);
    box.appendChild(head);
    box.appendChild(el("p", "ph-sub", e.wallets.length + (e.wallets.length === 1 ? " wallet" : " wallets") + " behind this number · price now " + usd(e.price)));
    var table = el("table"), tr = el("tr");
    ["Wallet", "Holds", "Entry", "Worth now", "Realized total", last].forEach(function (h) { tr.appendChild(el("th", null, h)); });
    table.appendChild(el("thead")).appendChild(tr);
    var body = table.appendChild(el("tbody"));
    function row(w) {
      var r = el("tr");
      function cell(label, text, cls) { var c = el("td", cls, text); c.setAttribute("data-l", label); r.appendChild(c); return c; }
      var a = el("a", null, w.wallet.slice(0, 6) + "…" + w.wallet.slice(-4)); a.href = window.tokenExplorer(e.chain, w.wallet); a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; a.title = w.wallet;
      cell("Wallet", null, "ph-w").appendChild(a);
      cell("Holds", w.share.toFixed(2) + "%");
      cell("Entry", w.entry ? usd(w.entry) : "—");
      cell("Worth now", w.value < 0.01 ? "$0" : usd(w.value));
      cell("Realized total", Math.abs(w.realized) >= 1 ? money(w.realized) : "$0");
      cell(last, share ? pct(w.delta, 2) : money(w.delta), w.delta > 0 ? "up" : w.delta < 0 ? "down" : "");
      body.appendChild(r);
    }
    e.wallets.slice(0, PROOF_FIRST).forEach(row);
    box.appendChild(table);
    if (e.wallets.length > PROOF_FIRST) {
      var more = el("button", "ph-more", "Show all " + e.wallets.length); more.type = "button";
      more.onclick = function () { e.wallets.slice(PROOF_FIRST).forEach(row); more.remove(); };
      box.appendChild(more);
    }
    var sum = e.wallets.reduce(function (s, w) { if (w.delta > 0) s.up += w.delta; else s.down += w.delta; return s; }, { up: 0, down: 0 });
    box.appendChild(el("p", "ph-sum", share ? "Net trades of these wallets: " + pct(e.totals.traded, 2) + " of supply, holdings changed by " + pct(e.totals.held, 2) + ". The card shows the smaller of the two, so transfers do not count."
      : "Gains " + money(Math.round(sum.up)) + " · losses " + money(Math.round(sum.down)) + (money_ ? ". The card shows the larger side." : " · net " + money(Math.round(sum.up + sum.down)))));
    var go = el("a", "ph-go", "Open the " + e.symbol + " bay →"); go.href = "/bay/" + encodeURIComponent(e.key);
    box.appendChild(go);
    box.showModal();
  }
  /* щелчок по затемнению вокруг окна закрывает его */
  $("proof").addEventListener("click", function (ev) { if (ev.target === this) this.close(); });
  function pulse(p) {
    var box = $("pulse"); box.textContent = "";
    $("pulseNote").textContent = p.events.length ? "" : "No significant whale events in the last " + p.hours + "h.";
    p.events.forEach(function (e) {
      var k = EVENT[e.type], share = e.type === "accumulation" || e.type === "distribution";
      var a = el("a", "ev"); a.href = "/bay/" + encodeURIComponent(e.key);
      a.appendChild(el("small", null, e.symbol + " · " + (CHAINS[e.chain] || e.chain)));
      a.appendChild(el("b", e.value > 0 ? "up" : "down", share ? signed(e.value, 1, "%") : money(e.value)));
      a.appendChild(el("span", null, k.name + " · " + p.hours + "h"));
      a.appendChild(el("small", null, k.unit + (e.other ? " · " + k.other + money(e.other) : "")));
      /* клик показывает кошельки за числом; Ctrl, Cmd и средняя кнопка по-прежнему открывают залив */
      if (e.wallets) a.addEventListener("click", function (ev) {
        if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button) return;
        ev.preventDefault();
        proof(e, p.hours);
      });
      box.appendChild(a);
    });
  }

  $("pulseI").addEventListener("click", function () {
    var help = $("pulseHelp");
    help.hidden = !help.hidden;
    this.setAttribute("aria-expanded", String(!help.hidden));
  });

  /* блок событий сам обновляется раз в пять минут, остальная страница не меняется; в скрытой вкладке запросов нет.
     Сервер отдаёт готовый расчёт и пересчитывает его в фоне: если пришёл старый, через 20 с спрашиваем ещё раз */
  var PULSE_EVERY = 300000, pulseAt = Date.now();
  function freshPulse(again) {
    fetch("/api/heat").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) {
      if (j.pulse) pulse(j.pulse);
      if (!again && Date.now() - j.at > 90000) setTimeout(function () { freshPulse(true); }, 20000);
    }).catch(function () { /* нет связи: остаются прежние карточки */ });
  }
  function tickPulse() {
    if (document.hidden || Date.now() - pulseAt < PULSE_EVERY) return;
    pulseAt = Date.now(); freshPulse(false);
  }
  setInterval(tickPulse, 30000);
  document.addEventListener("visibilitychange", tickPulse);

  /* свои позиции и избранное — только вошедшему: кошельки из «Моих кошельков» и тот, которым вошли; «смотреть как» подменяет их */
  var asked = 0;
  function loadMe() {
    var n = ++asked;
    function done(me) {
      if (n !== asked) return;
      if (!me) forget();
      ME = me; build(); if (META) { book(); draw(); }
      repin();
    }
    Promise.all([import("/my-wallets.js"), import("/token-picker.js")]).then(function (mod) {
      return mod[0].loadMine().then(function (mine) {
        if (mine.where === "local") return done(null);
        var addrs = mine.wallets.map(function (w) { return w.wallet; });
        if (mine.address && !addrs.some(function (a) { return a.toLowerCase() === mine.address.toLowerCase(); })) addrs.unshift(mine.address);
        var pos = addrs.length ? fetch("/api/mine-all?addrs=" + encodeURIComponent(addrs.slice(0, 20).join(",")), { credentials: "same-origin", headers: { "x-gate-quiet": "1" } }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }) : Promise.resolve({ tokens: {} });
        return Promise.all([pos, mod[1].loadFavs()]).then(function (x) {
          var favs = {}; x[1].keys.forEach(function (k) { favs[k] = true; });
          done({ held: x[0].tokens || {}, favs: favs });
        });
      });
    }).catch(function () { /* нет связи: остаётся запомненное */ });
  }
  window.addEventListener("gate:change", function (e) { if (e.detail && e.detail.address) loadMe(); else { asked++; forget(); ME = null; build(); if (META) { book(); draw(); } repin(); } });

  document.addEventListener("click", closeAll);
  window.addEventListener("resize", draw);
  /* при прокрутке вниз наверху остаются переключатель своих токенов и период; обёртка держит его место, чтобы страница не прыгала */
  var pin = $("pin");
  function stick() {
    var on = pin.getBoundingClientRect().top <= 8;
    if (on === pin.classList.contains("stuck")) return;
    pin.style.width = on ? pin.offsetWidth + "px" : "";
    pin.style.height = on ? pin.offsetHeight + "px" : "";
    pin.classList.toggle("stuck", on);
  }
  /* переключатель появился или пропал, пока плашка закреплена: размеры держателя считаются заново */
  function repin() { pin.classList.remove("stuck"); pin.style.width = pin.style.height = ""; stick(); }
  window.addEventListener("scroll", stick, { passive: true });
  window.addEventListener("resize", stick);
  ME = recall(); build(); draw(); loadMe();
  /* запрос стартует в <head> (window.__heat), чтобы данные шли параллельно со скриптом; без него — обычный fetch */
  (window.__heat || fetch("/api/heat").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })).then(function (j) {
    DATA = j.tokens || []; STOPPED = j.stopped || []; META = j.meta; STAMP = j.at; funnel(); build(); if (j.pulse) pulse(j.pulse); draw();
  }).catch(function () { msg.textContent = "Could not load the chart. Reload the page to try again."; $("pulseNote").textContent = "Could not load events."; });
})();
