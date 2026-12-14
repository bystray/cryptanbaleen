/**
 * Кнопка кошелька («Connect wallet») в шапке и окно доступа к полному деску. Подключается на обеих страницах обычным <script>.
 * Вход: eth_requestAccounts → /api/gate/nonce → personal_sign → /api/gate/login. Кошелёк берётся из браузера
 * (window.ethereum), а где его нет (Safari на телефоне) — через WalletConnect. Остаток и доступ решает сервер,
 * здесь только показ. Если закрытый адрес API ответил отказом (поле gate в ответе), окно открывается само.
 * Рядом неяркая ссылка «API»: всем она открывает страницу-заглушку /api-key, вошедшему администратору — /admin.
 * Отдельной ссылки на админку в шапке нет намеренно.
 * Стоят вместе в правом верхнем углу: сначала кошелёк; на телефоне подпись кошелька короче.
 */
(() => {
  const css = `
  .gt-actions { margin-left:auto; display:flex; align-items:center; gap:8px; }
  .gt-btn { box-sizing:border-box; min-height:36px; padding:6px 12px; border:1px solid var(--accent); border-radius:8px; background:transparent; color:var(--accent); font:inherit; cursor:pointer; white-space:nowrap; }
  .gt-key { display:inline-flex; align-items:center; box-sizing:border-box; min-height:36px; padding:6px 4px; color:var(--muted, #6a7280); font:14px/1.2 system-ui,sans-serif; text-decoration:none; white-space:nowrap; }
  .gt-key:hover { color:var(--accent); }
  .gt-soon { margin-left:4px; padding:2px 5px; border:1px solid var(--line, var(--border, #e3e6eb)); border-radius:999px; font-size:10px; line-height:1.2; }
  .gt-btn[hidden], .gt-mini { display:none; }
  header.sea-top .gt-actions, .site-top .gt-actions { order:2; }
  @media (max-width:720px) { header.sea-top .gt-actions, .site-top .gt-actions { order:0; } header.top .gt-actions { order:1; } }
  @media (max-width:480px) { .gt-full { display:none; } .gt-mini { display:inline; } .gt-actions { gap:6px; } .gt-btn { padding:6px 9px; } }
  .gt-btn.full { border-color:var(--up, var(--buy, #0e9f6e)); color:var(--up, var(--buy, #0e9f6e)); }
  .gt-pop { position:fixed; top:64px; right:24px; z-index:100; width:min(360px, calc(100vw - 32px)); padding:16px; border-radius:12px; border:1px solid var(--line, var(--border, #e3e6eb));
    background:var(--card, var(--bg-surface, #fff)); color:var(--ink, var(--text-primary, #15181d)); box-shadow:0 6px 24px rgba(0,0,0,.18); font:14px/1.45 system-ui,sans-serif; max-height:calc(100vh - 80px); overflow:auto; }
  .gt-pop[hidden] { display:none; }
  .gt-pop h3 { margin:0 0 6px; font-size:16px; } .gt-pop p { margin:6px 0; }
  .gt-mute { color:var(--mute, var(--text-muted, #6a7280)); font-size:13px; }
  .gt-row { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
  .gt-row button, .gt-row a { padding:7px 14px; border-radius:8px; font:inherit; cursor:pointer; text-decoration:none; border:1px solid var(--accent); }
  .gt-go { background:var(--accent); color:#fff; } .gt-sec { background:transparent; color:var(--accent); }
  .gt-err { color:var(--down, var(--sell, #d64545)); min-height:1em; margin-top:8px; font-size:13px; } .gt-err.info { color:inherit; }
  .gt-ok { color:var(--up, var(--buy, #0e9f6e)); font-weight:600; }
  .gt-wc { display:flex; flex-direction:column; gap:8px; margin-top:10px; } .gt-wc:empty { display:none; }
  .gt-wc a, .gt-wc button { display:block; box-sizing:border-box; width:100%; min-height:44px; padding:11px 14px; border:1px solid var(--accent); border-radius:8px; background:transparent; color:var(--accent); font:inherit; text-align:center; text-decoration:none; cursor:pointer; }
  .gt-legal { margin-top:10px; font-size:11px; color:var(--mute, var(--text-muted, #6a7280)); } .gt-legal a { color:inherit; }`;
  const st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  const nf = (v) => v >= 1e6 ? (v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : v >= 1e3 ? (v / 1e3).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "K" : v.toLocaleString("en-US", { maximumFractionDigits: v < 1e3 ? 3 : 0 });
  const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const origFetch = window.fetch.bind(window);
  let S = null, busy = false;
  const onAdmin = location.pathname === "/admin.html";
  /* страница-заглушка ключа: отсюда администратор входит и попадает в админку */
  const onKey = location.pathname === "/api-key";
  /* на странице «Мои кошельки» вход нужен, чтобы хранить список на сервере */
  const onMe = location.pathname === "/me" || location.pathname === "/me.html";

  const key = document.createElement("a");
  key.className = "gt-key";
  key.innerHTML = 'API <span class="gt-soon">soon</span>';
  key.href = "/api-key";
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
    const actions = document.createElement("span");
    actions.className = "gt-actions";
    actions.append(btn, key);
    (document.querySelector("header .wrap") || document.querySelector("header") || document.body).append(actions);
    document.body.appendChild(pop);
  }

  async function getJson(path, body) {
    const r = await origFetch(path, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.json();
  }

  function paint(reason) {
    key.href = S?.admin ? "/admin" : "/api-key";
    if (!S || !S.enabled) { btn.hidden = true; return; }
    /* loginButton: false в настройках убирает кнопку у невошедших; вошедшему она нужна, чтобы выйти */
    btn.hidden = !S.loginButton && !S.address && !onAdmin && !onMe;
    btn.classList.toggle("full", !!S.full);
    const full = !S.address ? "Connect wallet" : `${short(S.address)} · ${nf(S.held)} ${S.symbol}` + (S.full ? " ✓" : "");
    const mini = !S.address ? "Connect" : "…" + S.address.slice(-4) + (S.full ? " ✓" : "");
    btn.innerHTML = `<span class="gt-full">${esc(full)}</span><span class="gt-mini">${esc(mini)}</span>`;
    btn.title = S.address ? full : "Sign in with your wallet";
    const need = `${nf(S.threshold)} ${S.symbol}`;
    let h = `<h3>${onAdmin ? "Admin sign-in" : (onMe || onKey) && !S.address ? "Wallet sign-in" : "Full desk"}</h3>`;
    if (reason) h += `<p>${esc(reason)}</p>`;
    if (onMe && !S.address) h += `<p class="gt-mute">Sign in with any of your EVM wallets so that your wallet list is stored on the server and visible on any device. Signing in means signing one message: it is not a transaction, it costs nothing and gives no right to move funds.</p>`;
    else if (onKey && S.address) h += S.admin ? "" : `<p class="gt-mute">This wallet is not an administrator. Keys are not issued yet.</p>`;
    else h += onAdmin || onKey ? `<p class="gt-mute">Signing in means signing one message: it is not a transaction, it costs nothing and gives no right to move funds.</p>` : `<p class="gt-mute">Tokens on the main page are open to everyone without signing in. The rest is open to holders of ${esc(need)} on the Robinhood Chain network. Signing in means signing one message: it is not a transaction, it costs nothing and gives no right to move funds. The server re-checks the balance every 15 minutes.</p>`;
    if (S.address && !onKey) h += S.full ? `<p class="gt-ok">${short(S.address)}: ${esc(nf(S.held))} ${esc(S.symbol)}, access granted</p>` : `<p>${short(S.address)}: ${esc(nf(S.held))} of ${esc(need)}</p>`;
    h += `<div class="gt-row">`;
    if (!S.address || !S.full) h += `<button class="gt-go" data-a="in">${S.address ? "Sign in with another wallet" : "Sign in with wallet"}</button>`;
    if (S.address && !S.full && !onKey) h += `<button class="gt-sec" data-a="re">Check again</button>`;
    if (S.buyUrl && !S.full && !onAdmin && !onKey) h += `<a class="gt-sec" href="${esc(S.buyUrl)}" target="_blank" rel="noreferrer">Buy ${esc(S.symbol)}</a>`;
    if (S.address) h += `<button class="gt-sec" data-a="out">Sign out</button>`;
    h += `<button class="gt-sec" data-a="x">Close</button></div><div class="gt-err" id="gt-err" role="status"></div><div class="gt-wc" id="gt-wc"></div>`;
    /* уведомление требуется лицензией библиотеки */
    if (!window.ethereum && S.walletConnect) h += `<div class="gt-legal">Connecting via WalletConnect. Portions © 2025 Reown, Inc. All Rights Reserved · <a href="/vendor/walletconnect-LICENSE.md" target="_blank" rel="noreferrer">license</a> · <a href="/vendor/NOTICE.md" target="_blank" rel="noreferrer">notices</a></div>`;
    pop.innerHTML = h;
  }
  const say = (m, info) => { const e = pop.querySelector("#gt-err"); if (e) { e.textContent = m; e.classList.toggle("info", !!info); } };

  /* страницы узнают о входе и выходе событием gate:change (detail — состояние входа) */
  const changed = () => window.dispatchEvent(new CustomEvent("gate:change", { detail: S }));
  async function refresh(reason) {
    const was = S && S.address;
    try { S = await getJson("/api/gate"); } catch { return; }
    paint(reason);
    if ((S && S.address) !== was) changed();
  }

  /* ── WalletConnect: связь с приложением кошелька, когда в самом браузере его нет ── */
  /* ссылки, открывающие приложение кошелька с запросом подключения; «Другой кошелёк» отдаёт схему wc: системе */
  const WALLETS = [["MetaMask", "https://metamask.app.link/wc?uri="], ["Trust Wallet", "https://link.trustwallet.com/wc?uri="], ["Rainbow", "https://rnbwapp.com/wc?uri="]];
  const wcBox = () => pop.querySelector("#gt-wc");
  function link(text, href, newTab) {
    const a = document.createElement("a");
    a.textContent = text; a.href = href; a.rel = "noreferrer";
    if (newTab) a.target = "_blank";
    return a;
  }
  function action(text, onclick) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = text; b.onclick = onclick;
    return b;
  }
  /* QR-код ссылки подключения: для компьютера, где кошелёк на телефоне; рисуется как SVG из квадратов, без картинок и внешних адресов */
  async function qrOf(uri) {
    const { default: qrcode } = await import("/vendor/qrcode.mjs");
    const q = qrcode(0, "L"); q.addData(uri); q.make();
    const n = q.getModuleCount(), m = 4, NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg"), bg = document.createElementNS(NS, "rect"), path = document.createElementNS(NS, "path");
    svg.setAttribute("viewBox", `0 0 ${n + 2 * m} ${n + 2 * m}`); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "QR code for connecting a wallet");
    svg.setAttribute("shape-rendering", "crispEdges"); svg.style.cssText = "width:100%;max-width:240px;align-self:center;background:#fff;border-radius:8px";
    bg.setAttribute("width", n + 2 * m); bg.setAttribute("height", n + 2 * m); bg.setAttribute("fill", "#fff");
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    path.setAttribute("d", d); path.setAttribute("fill", "#000");
    svg.append(bg, path);
    return svg;
  }
  function showWallets(uri) {
    const box = wcBox();
    if (!box) return;
    say("Scan the QR code with your phone's wallet app or pick a wallet below, confirm the connection and come back to this page.", true);
    qrOf(uri).then((svg) => { if (wcBox() === box) box.prepend(svg); }, () => {});
    const copy = action("Copy connection link", () => navigator.clipboard.writeText(uri).then(() => { copy.textContent = "Link copied"; }, () => say("Could not copy the link.")));
    box.replaceChildren(...WALLETS.map(([name, base]) => link(name, base + encodeURIComponent(uri), true)), link("Other wallet", uri), copy, action("Cancel", () => location.reload()));
  }
  /* адрес возврата сообщает сам кошелёк: исполняемые схемы не принимаются */
  function walletLink(provider) {
    const r = provider.session?.peer?.metadata?.redirect;
    const href = r?.native || r?.universal;
    return href && !/^\s*(javascript|data|vbscript):/i.test(href) ? href : null;
  }
  async function walletConnect() {
    say("Loading WalletConnect…", true);
    const { EthereumProvider } = await import("/vendor/walletconnect.js");
    const provider = await EthereumProvider.init({
      projectId: S.walletConnect, showQrModal: false, optionalChains: [1, S.chainId], optionalMethods: ["personal_sign"],
      metadata: { name: "Baleen", description: "Token holder positions", url: location.origin, icons: [] },
    });
    if (provider.session) await provider.disconnect().catch(() => {}); // прошлое подключение могло быть к другому кошельку
    provider.on("display_uri", showWallets);
    await provider.connect();
    return provider;
  }
  const hexText = (s) => "0x" + [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");

  async function signIn() {
    if (busy) return;
    const injected = window.ethereum;
    if (!injected && !S?.walletConnect) return say("No wallet found in the browser. Install MetaMask, Rabby or another EVM wallet.");
    busy = true; say("Confirm in your wallet…", true);
    let remote = null;
    try {
      const eth = injected || (remote = await walletConnect());
      const accts = injected ? await eth.request({ method: "eth_requestAccounts" }) : eth.accounts;
      const addr = (accts && accts[0] || "").toLowerCase();
      if (!addr) throw new Error("the wallet gave no address");
      const n = await getJson("/api/gate/nonce", { address: addr });
      if (!n.ok) throw new Error(n.error || "could not start sign-in");
      let message = n.message;
      if (remote) {
        message = hexText(n.message);
        say("Now sign the message in your wallet and come back to this page.", true);
        const back = walletLink(remote);
        wcBox()?.replaceChildren(...(back ? [link("Open wallet", back)] : []), action("Cancel", () => location.reload()));
      }
      const sig = await eth.request({ method: "personal_sign", params: [message, addr] }); // порядок: сообщение, адрес
      const d = await getJson("/api/gate/login", { address: addr, signature: sig });
      if (!d.ok) throw new Error(d.error || "sign-in failed");
      /* нужна была только подпись: дальше действует сессия сайта */
      if (remote) await remote.disconnect().catch(() => {});
      S = d;
      paint();
      changed();
      if (onKey) { if (d.admin) location.assign("/admin"); } else if (d.full || onAdmin) location.reload(); // перезапросить закрытые данные
    } catch (e) {
      const m = (e && e.message) || "sign-in failed";
      wcBox()?.replaceChildren();
      say(/reject|denied|4001/i.test(m + (e && e.code)) ? "Sign-in cancelled." : m);
      if (remote) remote.disconnect().catch(() => {});
    } finally { busy = false; }
  }

  btn.addEventListener("click", () => { pop.hidden = !pop.hidden; });
  pop.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "x") pop.hidden = true;
    if (a === "in") signIn();
    if (a === "re") { say("Checking…", true); await refresh(); }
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
