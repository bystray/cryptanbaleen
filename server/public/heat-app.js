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
  function lum(c) { return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; }
  function usd(v) { return v == null ? "—" : v < 0.01 ? "$" + v.toPrecision(2) : v < 100 ? "$" + v.toFixed(v < 1 ? 4 : 2) : "$" + Math.round(v).toLocaleString("en-US"); }

  var GRAY = [201, 204, 211], RED = [196, 60, 60], GREEN = [18, 134, 90];
  /* доллары коротко и со знаком: +$48.2K, −$3.1M */
  function money(v) { var a = Math.abs(v); return (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + (a >= 1e6 ? (a / 1e6).toFixed(1) + "M" : a >= 1e3 ? (a / 1e3).toFixed(1) + "K" : a.toFixed(0)); }
  /* на сколько изменился P/L китов за выбранный период: { realized, unrealized } или null */
  function plChange(r) { return (r.pl && r.pl.change && r.pl.change[st.p]) || null; }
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
      main: function (r) { var n = r.pl && r.pl.now; return n ? money(n.realized + n.unrealized) : "—"; },
      /* крупно — сколько всего сейчас; под ним изменение за выбранный период и из чего оно сложилось; на узкой плитке вместо слов буквы */
      sub: function (r, w) { var c = plChange(r); if (!c) return periodName() + ": no data"; return [periodName() + ": " + money(c.realized + c.unrealized), (w >= 130 ? "realized " : "R ") + money(c.realized), (w >= 130 ? "unrealized " : "U ") + money(c.unrealized)]; } },
    w: { name: "Whale count", short: "Count", lo: "fewer whales", hi: "more whales",
      color: function (r) { return diverge(net(r), 3, RED, GREEN, 0.5); },
      main: function (r) { var v = net(r); return v ? signed(v, 0, "") + (Math.abs(v) === 1 ? " whale" : " whales") : whalesText(r.whales); },
      sub: function (r) { return net(r) ? whalesText(r.whales) + " now" : ""; } },
    s: { name: "Whales' share", short: "Share", lo: "share fell", hi: "share grew",
      color: function (r) { var m = mv(r); return m ? diverge(m[2], 3, RED, GREEN, 0.05) : GRAY; },
      main: function (r) { var m = mv(r); return m && Math.abs(m[2]) >= 0.05 ? signed(m[2], 1, " pp") : r.share.toFixed(0) + "%"; },
      sub: function (r) { var m = mv(r); return m && Math.abs(m[2]) >= 0.05 ? r.share.toFixed(0) + "% of supply" : ""; } },
    m: { name: "Whale median entry", short: "Median", lo: "median fell", hi: "median grew",
      color: function (r) { var c = medChange(r); return c == null ? GRAY : diverge(c, 0.5, RED, GREEN, 0.01); },
      main: function (r) { return r.median == null ? "—" : usd(r.median); },
      sub: function (r) { var c = medChange(r); return c == null ? "" : signed(c * 100, 0, "%"); } }
  };
  var RAMP = "linear-gradient(90deg,rgb(196,60,60),#c9ccd3,rgb(18,134,90))";
  var GROUP = { none: "No grouping", chain: "By chain" };
  /* размер плитки: по умолчанию корень из капитализации (иначе один крупный токен занимает полкарты, а мелкие не видны), либо сама капитализация, либо все плитки равны */
  var SIZE = { sqrt: "Market cap, square root", cap: "Market cap", eq: "Equal tiles" };
  var SIZEV = { sqrt: function (r) { return Math.sqrt(r.cap); }, cap: function (r) { return r.cap; }, eq: function () { return 1; } };
  var st = { g: "none", p: 1, k: "p", z: "sqrt" };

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
  function tile(o) {
    var r = o.it.r, par = PARAM[st.k], col = par.color(r), m = Math.min(o.w, o.h), av = Math.max(0, Math.min(44, m * 0.36));
    var d = el("a", "t" + (r.stale ? " old" : "") + (st.k === "p" && !plChange(r) ? " nd" : "")); /* нет данных — не то же, что без изменений: штриховка */
    d.href = "/bay/" + encodeURIComponent(r.key);
    d.style.cssText = "left:" + o.x + "px;top:" + o.y + "px;width:" + o.w + "px;height:" + o.h + "px;background-color:rgb(" + col.join(",") + ");color:" + (lum(col) > 170 ? "#10202e" : "#fff");
    /* на мелкой плитке остаётся тикер, ужатый по ширине плитки; аватар только если помещается над ним */
    var small = m < 58, tf = Math.min(11, (o.w - 4) / (r.symbol.length * 0.62));
    if (small && tf >= 6 && o.h >= tf * 1.3 + 4) {
      var avFit = av >= 12 && o.h >= av + tf * 1.3 + 8;
      if (avFit) d.appendChild(avatar(r, av));
      var tk = el("div", "nm", r.symbol); tk.style.fontSize = tf + "px"; tk.style.marginTop = avFit ? "2px" : "0"; d.appendChild(tk);
    } else if (m >= 22 && av >= 12) d.appendChild(avatar(r, av));
    if (!small) {
      var fs = Math.max(11, Math.min(22, m * 0.13));
      var n = el("div", "nm", r.symbol); n.style.fontSize = fs + "px"; d.appendChild(n);
      var vl = el("div", "vl", par.main(r)); vl.style.fontSize = Math.max(10, fs * 0.85) + "px"; d.appendChild(vl);
      /* строки под значением — сколько помещается по высоте; первая важнее остальных */
      var ss = Math.max(10, fs * 0.7), room = Math.floor((o.h - (m >= 22 && av >= 12 ? av + 4 : 0) - fs * 2.3 - 6) / (ss * 1.2));
      var sub = st.k === "p" || m >= 84 ? par.sub(r, o.w) : "";   /* у остальных параметров вторая строка только на крупных плитках */
      /* разбивка P/L показывается только целиком: одна часть без другой вводит в заблуждение */
      if (st.k === "p" && room < 3) room = Math.min(room, 1);
      if (sub && room > 0) [].concat(sub).slice(0, room).forEach(function (line) { var sb = el("div", "vl sub", line); sb.style.fontSize = ss + "px"; d.appendChild(sb); });
    }
    /* подсказки при наведении нет: цвет и значение читаются с самой плитки; для чтения с экрана у плитки есть название */
    d.setAttribute("aria-label", r.symbol + ", " + (CHAINS[r.chain] || r.chain));
    mapEl.appendChild(d);
  }

  function draw() {
    var W = mapEl.clientWidth, H = mapEl.clientHeight, out = [];
    mapEl.textContent = "";
    /* порядок по капитализации нужен и при равных плитках: они идут от крупного токена к мелкому */
    var items = DATA.filter(function (r) { return r.cap > 0; }).sort(function (a, b) { return b.cap - a.cap; }).map(function (r) { return { r: r, v: SIZEV[st.z](r) }; });
    if (st.g === "none") { squarify(items, 0, 0, W, H, out); out.forEach(tile); }
    else {
      var gs = ORDER.map(function (c) { var list = items.filter(function (i) { return i.r.chain === c; }); return { c: c, items: list, v: list.reduce(function (s, i) { return s + i.v; }, 0) }; }).filter(function (g) { return g.items.length; }), go = [];
      squarify(gs, 0, 0, W, H, go);
      go.forEach(function (g) {
        var l = el("div", "gl", CHAINS[g.it.c]); l.style.left = g.x + "px"; l.style.top = g.y + "px"; mapEl.appendChild(l);
        var o2 = []; squarify(g.it.items, g.x, g.y + 20, g.w, g.h - 20, o2); o2.forEach(tile);
      });
    }
    $("ramp").style.background = RAMP; $("lgL").textContent = PARAM[st.k].lo; $("lgR").textContent = PARAM[st.k].hi;
    $("vG").textContent = GROUP[st.g]; $("vZ").textContent = SIZE[st.z];
    var noPrice = DATA.length - items.length;
    msg.textContent = !DATA.length ? "" : noPrice ? noPrice + " token" + (noPrice > 1 ? "s" : "") + " without a price are not on the map." : "";
  }

  function closeAll() { ["mG", "mZ"].forEach(function (i) { $(i).classList.remove("open"); }); }
  function menu(id, btn, key, groups) {
    var box = $(id); box.textContent = "";
    groups.forEach(function (g, gi) {
      if (gi) box.appendChild(el("hr"));
      if (g.h) box.appendChild(el("div", "h", g.h));
      g.items.forEach(function (it) {
        var o = el("div", "o" + (st[key] === it[0] ? " on" : ""), it[1]); o.setAttribute("role", "option");
        o.onclick = function (e) { e.stopPropagation(); st[key] = it[0]; closeAll(); build(); draw(); };
        box.appendChild(o);
      });
    });
    $(btn).onclick = function (e) { e.stopPropagation(); var was = box.classList.contains("open"); closeAll(); if (!was) box.classList.add("open"); };
  }
  function build() {
    menu("mG", "bG", "g", [{ items: Object.keys(GROUP).map(function (k) { return [k, GROUP[k]]; }) }]);
    menu("mZ", "bZ", "z", [{ items: Object.keys(SIZE).map(function (k) { return [k, SIZE[k]]; }) }]);
    var par = $("par"); par.textContent = "";
    Object.keys(PARAM).forEach(function (k) {
      /* на узком экране вместо полной подписи короткая (heat.css, .f и .s): три полные в ряд не помещаются */
      var b = el("button", k === st.k ? "on" : ""); b.type = "button"; b.setAttribute("aria-label", PARAM[k].name);
      b.appendChild(el("span", "f", PARAM[k].name)); b.appendChild(el("span", "s", PARAM[k].short));
      b.onclick = function () { st.k = k; build(); draw(); };
      par.appendChild(b);
    });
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
    var b = $("book"); b.textContent = "";
    STOPPED.forEach(function (r) {
      var a = el("a", null, r.symbol); a.href = "/bay/" + encodeURIComponent(r.key); a.appendChild(el("small", null, CHAINS[r.chain] || r.chain)); b.appendChild(a);
    });
    $("stoppedNote").textContent = STOPPED.length ? "Tokens we no longer update." : "Nothing stopped yet.";
    $("stamp").textContent = "Live figures · updated " + new Date(STAMP).toLocaleTimeString();
  }

  /* Ocean Pulse: до трёх событий китов за сутки, карточка ведёт в Залив токена. Выводы о сделках — только там, где были сделки. */
  var EVENT = {
    profit: { name: "Profit taking", unit: "gross, from sales", other: "losses " },
    loss: { name: "Realized loss", unit: "gross, from sales", other: "gains " },
    accumulation: { name: "Accumulation", unit: "of supply, bought" },
    distribution: { name: "Distribution", unit: "of supply, sold" },
    unrealized: { name: "Unrealized P/L", unit: "unrealized change" }
  };
  function pulse(p) {
    var box = $("pulse"); box.textContent = "";
    $("pulseNote").textContent = p.events.length ? "" : "No significant whale events in the last " + p.hours + "h.";
    p.events.forEach(function (e) {
      var k = EVENT[e.type], share = e.type === "accumulation" || e.type === "distribution";
      var a = el("a", "ev"); a.href = "/bay/" + encodeURIComponent(e.key);
      a.appendChild(el("small", null, e.symbol + " · " + (CHAINS[e.chain] || e.chain)));
      a.appendChild(el("b", e.value > 0 ? "up" : "down", share ? signed(e.value, 1, " pp") : money(e.value)));
      a.appendChild(el("span", null, k.name + " · " + p.hours + "h"));
      a.appendChild(el("small", null, k.unit + (e.other ? " · " + k.other + money(e.other) : "")));
      box.appendChild(a);
    });
  }

  document.addEventListener("click", closeAll);
  window.addEventListener("resize", draw);
  build(); draw();
  /* запрос стартует в <head> (window.__heat), чтобы данные шли параллельно со скриптом; без него — обычный fetch */
  (window.__heat || fetch("/api/heat").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })).then(function (j) {
    DATA = j.tokens || []; STOPPED = j.stopped || []; META = j.meta; STAMP = j.at; funnel(); if (j.pulse) pulse(j.pulse); draw();
  }).catch(function () { msg.textContent = "Could not load the chart. Reload the page to try again."; $("pulseNote").textContent = "Could not load events."; });
})();
