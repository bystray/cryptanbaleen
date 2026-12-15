/* Главная /sea: тепловая карта китов по /api/heat. Размер плитки — капитализация, число китов или их доля эмиссии;
   цвет — число китов, медиана входа китов относительно рынка или цена за 24 ч. Клик по плитке открывает Залив токена. */
(function () {
  "use strict";
  var CHAINS = { robinhood: "Robinhood", solana: "Solana", elysium: "Elysium" };
  var ORDER = ["robinhood", "solana", "elysium"];
  var $ = function (id) { return document.getElementById(id); };
  var mapEl = $("map"), tip = $("tip"), msg = $("msg");
  var DATA = [], META = null, STAMP = 0;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function mix(a, b, t) { return [0, 1, 2].map(function (i) { return Math.round(a[i] + (b[i] - a[i]) * t); }); }
  function step(t) { return Math.round(Math.min(1, Math.max(0, t)) * 5) / 5; }
  function lum(c) { return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; }
  function sgn(v, d) { return (v > 0 ? "+" : "") + v.toFixed(d); }
  function usd(v) { return v == null ? "—" : v < 0.01 ? "$" + v.toPrecision(2) : v < 100 ? "$" + v.toFixed(v < 1 ? 4 : 2) : "$" + Math.round(v).toLocaleString("en-US"); }
  function money(v) { return v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(1) + "K" : "$" + Math.round(v); }

  var GRAY = [201, 204, 211], RED = [196, 60, 60], GREEN = [18, 134, 90], BLUE = [47, 107, 255], ORANGE = [216, 102, 36], NAVY = [12, 27, 42];
  function diverge(v, max, neg, pos, dead) {
    var a = Math.abs(v);
    if (a < dead) return GRAY;
    return mix(GRAY, v < 0 ? neg : pos, Math.max(0.2, step((a - dead) / (max - dead))));
  }

  /* цвет плитки; null в данных — серая плитка без значения */
  var COLOR = {
    whales: { name: "Whale count", section: "Whales", val: function (r) { return r.whales; }, fmt: function (v) { return v + (v === 1 ? " whale" : " whales"); },
      color: function (r) { return mix([214, 224, 247], NAVY, step(r.whales / 12)); },
      ramp: "linear-gradient(90deg,rgb(214,224,247),rgb(12,27,42))", lo: "0", hi: "12+" },
    med: { name: "Whale median above market, %", section: "Whales", val: function (r) { return r.rel; }, fmt: function (v) { return sgn(v * 100, 0) + "%"; },
      color: function (r) { return r.rel == null ? GRAY : diverge(r.rel, 0.6, BLUE, ORANGE, 0.03); },
      ramp: "linear-gradient(90deg,rgb(47,107,255),#c9ccd3,rgb(216,102,36))", lo: "whales in profit", hi: "whales underwater" },
    price: { name: "Price change 24h, %", section: "Market", val: function (r) { return r.d24; }, fmt: function (v) { return sgn(v, 2) + "%"; },
      color: function (r) { return r.d24 == null ? GRAY : diverge(r.d24, 9, RED, GREEN, 0.35); },
      ramp: "linear-gradient(90deg,rgb(196,60,60),#c9ccd3,rgb(18,134,90))", lo: "−9%", hi: "+9%" }
  };
  var SIZE = {
    cap: { name: "Market cap", val: function (r) { return r.cap; } },
    whales: { name: "Whale count", val: function (r) { return r.whales + 0.5; } },
    share: { name: "Whales' share of supply", val: function (r) { return r.share + 0.5; } }
  };
  var GROUP = { none: "No grouping", chain: "By chain" };
  var st = { g: "none", s: "cap", c: "whales" };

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

  function hue(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; }
  function avatar(r, px) {
    var a = el("div", "av"); a.style.width = a.style.height = px + "px"; a.style.fontSize = Math.round(px * 0.42) + "px";
    a.style.background = "hsl(" + hue(r.key) + ",45%,42%)"; a.textContent = (r.symbol || "?")[0];
    var img = new Image(); img.alt = "";
    img.onload = function () { a.textContent = ""; a.appendChild(img); };
    img.src = "/api/icon?key=" + encodeURIComponent(r.key);
    return a;
  }
  function row(t, label, value) { var d = el("div", "r"); d.appendChild(el("span", null, label)); d.appendChild(el("span", null, value)); t.appendChild(d); }

  function showTip(e, r) {
    var b = mapEl.getBoundingClientRect();
    tip.textContent = "";
    var h = el("div"); h.appendChild(el("b", null, r.symbol)); h.appendChild(el("span", null, "  " + (CHAINS[r.chain] || r.chain))); h.lastChild.style.color = "var(--muted)"; tip.appendChild(h);
    row(tip, "Market cap", r.cap > 0 ? money(r.cap) : "—");
    row(tip, "Price", usd(r.price));
    row(tip, "24h", r.d24 == null ? "—" : sgn(r.d24, 2) + "%");
    row(tip, "Whales", r.whales + (r.whales ? " · " + r.share.toFixed(1) + "% of supply" : ""));
    row(tip, "Whale median entry", r.median == null ? "—" : usd(r.median) + " (" + sgn(r.rel * 100, 0) + "%)");
    if (r.stale) row(tip, "Data", "older than a day");
    tip.style.display = "block";
    tip.style.left = Math.max(4, Math.min(e.clientX - b.left + 14, mapEl.clientWidth - tip.offsetWidth - 4)) + "px";
    tip.style.top = Math.max(4, Math.min(e.clientY - b.top + 14, mapEl.clientHeight - tip.offsetHeight - 4)) + "px";
  }

  function tile(o) {
    var r = o.it.r, c = COLOR[st.c], col = c.color(r), m = Math.min(o.w, o.h), av = Math.max(0, Math.min(44, m * 0.36));
    var d = el("a", "t" + (r.stale ? " old" : ""));
    d.href = "/bay/" + encodeURIComponent(r.key);
    d.style.cssText = "left:" + o.x + "px;top:" + o.y + "px;width:" + o.w + "px;height:" + o.h + "px;background:rgb(" + col.join(",") + ");color:" + (lum(col) > 170 ? "#10202e" : "#fff");
    if (m >= 22 && av >= 12) d.appendChild(avatar(r, av));
    if (m >= 58) {
      var fs = Math.max(11, Math.min(22, m * 0.13)), v = c.val(r);
      var n = el("div", "nm", r.symbol); n.style.fontSize = fs + "px"; d.appendChild(n);
      var vl = el("div", "vl", v == null ? "—" : c.fmt(v)); vl.style.fontSize = Math.max(10, fs * 0.85) + "px"; d.appendChild(vl);
    }
    d.onmousemove = function (e) { showTip(e, r); };
    d.onmouseleave = function () { tip.style.display = "none"; };
    mapEl.appendChild(d);
  }

  function draw() {
    var W = mapEl.clientWidth, H = mapEl.clientHeight, size = SIZE[st.s].val, out = [];
    mapEl.textContent = ""; mapEl.appendChild(tip);
    var items = DATA.filter(function (r) { return r.cap > 0; }).map(function (r) { return { r: r, v: size(r) }; });
    if (st.g === "none") { squarify(items, 0, 0, W, H, out); out.forEach(tile); }
    else {
      var gs = ORDER.map(function (c) { var list = items.filter(function (i) { return i.r.chain === c; }); return { c: c, items: list, v: list.reduce(function (s, i) { return s + i.v; }, 0) }; }).filter(function (g) { return g.items.length; }), go = [];
      squarify(gs, 0, 0, W, H, go);
      go.forEach(function (g) {
        var l = el("div", "gl", CHAINS[g.it.c]); l.style.left = g.x + "px"; l.style.top = g.y + "px"; mapEl.appendChild(l);
        var o2 = []; squarify(g.it.items, g.x, g.y + 20, g.w, g.h - 20, o2); o2.forEach(tile);
      });
    }
    var c = COLOR[st.c];
    $("ramp").style.background = c.ramp; $("lgL").textContent = c.lo; $("lgR").textContent = c.hi;
    $("vG").textContent = GROUP[st.g]; $("vS").textContent = SIZE[st.s].name; $("vC").textContent = c.name;
    var noPrice = DATA.length - items.length;
    msg.textContent = !DATA.length ? "" : noPrice ? noPrice + " token" + (noPrice > 1 ? "s" : "") + " without a price are not on the map." : "";
  }

  function closeAll() { ["mG", "mS", "mC"].forEach(function (i) { $(i).classList.remove("open"); }); }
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
    menu("mS", "bS", "s", [{ items: Object.keys(SIZE).map(function (k) { return [k, SIZE[k].name]; }) }]);
    var secs = {}; Object.keys(COLOR).forEach(function (k) { (secs[COLOR[k].section] = secs[COLOR[k].section] || []).push([k, COLOR[k].name]); });
    menu("mC", "bC", "c", ["Whales", "Market"].map(function (s) { return { h: s, items: secs[s] }; }));
  }

  function funnel() {
    var f = $("fun"); f.textContent = "";
    [["In the system", META.all], ["Tracked", META.tracking], ["On the map", META.onMap, true], ["Stopped", META.stopped]].forEach(function (x) {
      var d = el("div", "fs" + (x[2] ? " on" : "")); d.appendChild(el("div", "k", x[0])); d.appendChild(el("div", "n", String(x[1]))); f.appendChild(d);
    });
    var b = $("book"); b.textContent = "";
    DATA.slice().sort(function (p, q) { return (q.cap || 0) - (p.cap || 0); }).forEach(function (r) {
      var a = el("a", null, r.symbol); a.href = "/bay/" + encodeURIComponent(r.key); a.appendChild(el("small", null, CHAINS[r.chain] || r.chain)); b.appendChild(a);
    });
    $("stamp").textContent = "Live figures · updated " + new Date(STAMP).toLocaleTimeString();
  }

  document.addEventListener("click", closeAll);
  window.addEventListener("resize", draw);
  build(); draw();
  fetch("/api/heat").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (j) {
    DATA = j.tokens || []; META = j.meta; STAMP = j.at; funnel(); draw();
  }).catch(function () { msg.textContent = "Could not load the chart. Reload the page to try again."; });
})();
