/* Меню сайта, общее для всех страниц. Верхний ряд: Map · <токен> · Radar · My wallets.
   На страницах токена (/bay/<токен>…) под вкладками токенов второй ряд: Bay · Holders · Clusters · Creator.
   <токен> — открытый, а на остальных страницах последний открытый; пока такого нет, пункта нет.
   Подключается сразу после </header>; страница токена зовёт window.siteNav.setToken(key, symbol) при смене токена. */
(function () {
  var nav = document.querySelector('nav[aria-label="Sections"]');
  if (!nav) return;
  var KEY = /^[\w-]+$/;
  var at = location.pathname.match(/^\/bay\/([\w-]+)(?:\/(positions|bubbles|dev))?\/?$/);
  var SUBS = [["navbay", "Bay", ""], ["navpos", "Holders", "positions"], ["navbub", "Clusters", "bubbles"], ["navdev", "Creator", "dev"]];

  function read(name) { try { return localStorage.getItem(name); } catch (e) { return null; } }
  function write(name, value) { try { localStorage.setItem(name, value); } catch (e) { /* без запоминания */ } }
  function link(box, text, href, on) {
    var a = document.createElement("a");
    a.textContent = text;
    a.href = href;
    if (on) { a.className = "on"; a.setAttribute("aria-current", "page"); }
    box.appendChild(a);
    return a;
  }

  link(nav, "Map", "/sea", location.pathname === "/sea");
  var tok = link(nav, "", "/sea", !!at);
  tok.id = "navtok";
  tok.hidden = true;
  link(nav, "Radar", "/longs", location.pathname === "/longs");
  link(nav, "My wallets", "/me", location.pathname === "/me");

  var row = null, title = null, subs = [];
  if (at) {
    row = document.createElement("nav");
    row.className = "token-nav";
    row.setAttribute("aria-label", "Token sections");
    title = document.createElement("b");
    row.appendChild(title);
    SUBS.forEach(function (s) {
      var a = link(row, s[1], "/bay/" + at[1], (at[2] || "") === s[2]);
      a.id = s[0];
      subs.push([a, s[2]]);
    });
    nav.parentNode.appendChild(row);
  }

  var current = null;
  function name(symbol) {
    tok.textContent = symbol;
    tok.hidden = false;
    if (title) title.textContent = symbol;
  }
  /* имя токена: от страницы, из прошлого раза или из списка токенов */
  function setToken(key, symbol) {
    if (!key || !KEY.test(key)) return;
    current = key;
    write("baleen-last-token", key);
    tok.href = "/bay/" + key;
    subs.forEach(function (s) { s[0].href = "/bay/" + key + (s[1] ? "/" + s[1] : ""); });
    var saved = (read("baleen-last-symbol") || "").split(" ");
    if (!symbol && saved[0] === key) symbol = saved.slice(1).join(" ");
    if (symbol) { write("baleen-last-symbol", key + " " + symbol); name(symbol); return; }
    tok.hidden = true;
    if (title) title.textContent = "";
    fetch("/api/tokens").then(function (r) { return r.json(); }).then(function (list) {
      var t = list.find(function (x) { return x.key === key; });
      if (t && current === key) setToken(key, t.symbol);
    }).catch(function () { /* без имени пункта нет */ });
  }

  window.siteNav = { setToken: setToken };
  setToken(at ? at[1] : read("baleen-last-token"));
})();
