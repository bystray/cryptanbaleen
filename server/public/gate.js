/**
 * Кнопка «Войти кошельком» в шапке и окно доступа к полному деску. Подключается на обеих страницах обычным <script>.
 * Вход: eth_requestAccounts → /api/gate/nonce → personal_sign → /api/gate/login. Остаток и доступ решает сервер,
 * здесь только показ. Если закрытый адрес API ответил отказом (поле gate в ответе), окно открывается само.
 */
(() => {
  const css = `
  .gt-btn { margin-left:auto; padding:6px 12px; border:1px solid var(--accent); border-radius:8px; background:transparent; color:var(--accent); font:inherit; cursor:pointer; white-space:nowrap; }
  .gt-btn.full { border-color:var(--up, var(--buy, #0e9f6e)); color:var(--up, var(--buy, #0e9f6e)); }
  .gt-pop { position:fixed; top:64px; right:24px; z-index:100; width:min(360px, calc(100vw - 32px)); padding:16px; border-radius:12px; border:1px solid var(--line, var(--border, #e3e6eb));
    background:var(--card, var(--bg-surface, #fff)); color:var(--ink, var(--text-primary, #15181d)); box-shadow:0 6px 24px rgba(0,0,0,.18); font:14px/1.45 system-ui,sans-serif; }
  .gt-pop[hidden] { display:none; }
  .gt-pop h3 { margin:0 0 6px; font-size:16px; } .gt-pop p { margin:6px 0; }
  .gt-mute { color:var(--mute, var(--text-muted, #6a7280)); font-size:13px; }
  .gt-row { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
  .gt-row button, .gt-row a { padding:7px 14px; border-radius:8px; font:inherit; cursor:pointer; text-decoration:none; border:1px solid var(--accent); }
  .gt-go { background:var(--accent); color:#fff; } .gt-sec { background:transparent; color:var(--accent); }
  .gt-err { color:var(--down, var(--sell, #d64545)); min-height:1em; margin-top:8px; font-size:13px; }
  .gt-ok { color:var(--up, var(--buy, #0e9f6e)); font-weight:600; }`;
  const st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  const nf = (v) => v >= 1e6 ? (v / 1e6).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " млн" : v >= 1e3 ? (v / 1e3).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " тыс" : v.toLocaleString("ru-RU", { maximumFractionDigits: 0 });
  const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const origFetch = window.fetch.bind(window);
  let S = null, busy = false;

  const btn = document.createElement("button");
  btn.className = "gt-btn";
  btn.type = "button";
  const pop = document.createElement("div");
  pop.className = "gt-pop";
  pop.hidden = true;
  pop.setAttribute("role", "dialog");
  document.addEventListener("DOMContentLoaded", mount);
  if (document.readyState !== "loading") mount();
  function mount() {
    if (btn.isConnected) return;
    (document.querySelector("header") || document.body).appendChild(btn);
    document.body.appendChild(pop);
  }

  async function getJson(path, body) {
    const r = await origFetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.json();
  }

  function paint(reason) {
    if (!S || !S.enabled) { btn.hidden = true; return; }
    /* пока на сайте нечего открывать входом, кнопки нет; вошедшему она нужна, чтобы выйти */
    btn.hidden = !S.loginButton && !S.address;
    btn.classList.toggle("full", !!S.full);
    btn.textContent = !S.address ? "Войти кошельком" : `${short(S.address)} · ${nf(S.held)} ${S.symbol}` + (S.full ? " ✓" : "");
    const need = `${nf(S.threshold)} ${S.symbol}`;
    let h = `<h3>Полный деск</h3>`;
    if (reason) h += `<p>${esc(reason)}</p>`;
    h += `<p class="gt-mute">Токены на главной открыты всем без входа. Остальное открыто держателям ${esc(need)} в сети Robinhood Chain. Вход — подпись одного сообщения: это не транзакция, она ничего не стоит и не даёт права распоряжаться средствами. Остаток сервер перепроверяет каждые 15 минут.</p>`;
    if (S.address) h += S.full ? `<p class="gt-ok">${short(S.address)}: ${esc(nf(S.held))} ${esc(S.symbol)}, доступ открыт</p>` : `<p>${short(S.address)}: ${esc(nf(S.held))} из ${esc(need)}</p>`;
    h += `<div class="gt-row">`;
    if (!S.address || !S.full) h += `<button class="gt-go" data-a="in">${S.address ? "Войти другим кошельком" : "Войти кошельком"}</button>`;
    if (S.address && !S.full) h += `<button class="gt-sec" data-a="re">Проверить снова</button>`;
    if (S.buyUrl && !S.full) h += `<a class="gt-sec" href="${esc(S.buyUrl)}" target="_blank" rel="noreferrer">Купить ${esc(S.symbol)}</a>`;
    if (S.address) h += `<button class="gt-sec" data-a="out">Выйти</button>`;
    h += `<button class="gt-sec" data-a="x">Закрыть</button></div><div class="gt-err" id="gt-err"></div>`;
    pop.innerHTML = h;
  }
  const say = (m) => { const e = pop.querySelector("#gt-err"); if (e) e.textContent = m; };

  async function refresh(reason) {
    try { S = await getJson("/api/gate"); } catch { return; }
    paint(reason);
  }

  async function signIn() {
    if (busy) return;
    const eth = window.ethereum;
    if (!eth) return say("Кошелёк в браузере не найден. Установите MetaMask, Rabby или другой кошелёк EVM.");
    busy = true; say("Подтвердите в кошельке…");
    try {
      const accts = await eth.request({ method: "eth_requestAccounts" });
      const addr = (accts && accts[0] || "").toLowerCase();
      if (!addr) throw new Error("кошелёк не дал адрес");
      const n = await getJson("/api/gate/nonce", { address: addr });
      if (!n.ok) throw new Error(n.error || "не удалось начать вход");
      const sig = await eth.request({ method: "personal_sign", params: [n.message, addr] }); // порядок: сообщение, адрес
      const d = await getJson("/api/gate/login", { address: addr, signature: sig });
      if (!d.ok) throw new Error(d.error || "вход не удался");
      S = d;
      paint();
      if (d.full) location.reload(); // перезапросить закрытые данные
    } catch (e) {
      const m = (e && e.message) || "вход не удался";
      say(/User rejected|denied|4001/i.test(m + (e && e.code)) ? "Вход отменён." : m);
    } finally { busy = false; }
  }

  btn.addEventListener("click", () => { pop.hidden = !pop.hidden; });
  pop.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "x") pop.hidden = true;
    if (a === "in") signIn();
    if (a === "re") { say("Проверяю…"); await refresh(); }
    if (a === "out") { await getJson("/api/gate/logout", {}); await refresh(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") pop.hidden = true; });

  // Отказ закрытого адреса API (ответ с полем gate) открывает окно с причиной; сам запрос страница обработает как обычную ошибку.
  window.fetch = async (...args) => {
    const r = await origFetch(...args);
    const h = args[1] && args[1].headers;
    const quiet = h && (h["x-gate-quiet"] || (typeof h.get === "function" && h.get("x-gate-quiet")));
    if ((r.status === 401 || r.status === 403) && !quiet) {
      r.clone().json().then((j) => { if (j && j.gate) { refresh(j.error).then(() => { pop.hidden = false; }); } }, () => {});
    }
    return r;
  };

  refresh();
})();
