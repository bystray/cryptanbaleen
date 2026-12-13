// Шапка токена, общая для «Позиций» и «Залива»: иконка со значком сети, название и копируемый адрес контракта.
// window.tokenId(token, title) → элемент; window.tokenTabIcon(token) → иконка для кнопки; token — запись из /api/tokens.
(() => {
  const NETS = {
    robinhood: { name: "Robinhood Chain", explorer: "https://robinhoodchain.blockscout.com/address/",
      mark: '<circle cx="8" cy="8" r="8" fill="#c3f53c"/><path d="M5.6 12V4h3.1a2.4 2.4 0 0 1 .5 4.75L11.2 12H9.3L7.6 9H7.3v3zm1.7-4.4h1.3a1.05 1.05 0 0 0 0-2.1H7.3z" fill="#111"/>' },
    elysium: { name: "Elysium", explorer: "https://elysium.kinetiq.xyz/address/",
      mark: '<circle cx="8" cy="8" r="8" fill="#0f2f2a"/><path d="M5 4h6v1.6H6.8v1.6h3.7v1.6H6.8v1.6H11V12H5z" fill="#97fce4"/>' },
    solana: { name: "Solana", explorer: "https://solscan.io/account/",
      mark: '<circle cx="8" cy="8" r="8" fill="#111"/><path d="M5.3 4.2h7l-1.6 1.7h-7zM3.7 7.15h7l1.6 1.7h-7zM5.3 10.1h7l-1.6 1.7h-7z" fill="#2ee6a8"/>' },
  };
  const css = document.createElement("style");
  css.textContent = `
  .tid { display:flex; align-items:center; gap:10px; min-width:0; }
  .tid-ic { position:relative; flex:none; width:32px; height:32px; }
  .tid-ic .ph, .tid-ic img { position:absolute; inset:0; width:100%; height:100%; border-radius:50%; }
  .tid-ic .ph { display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:600; background:color-mix(in srgb,currentColor 12%,transparent); }
  .tid-ic img { object-fit:cover; }
  .tid-net { position:absolute; right:-5px; bottom:-3px; width:17px; height:17px; border-radius:50%; border:1.5px solid #fff; overflow:hidden; line-height:0; }
  .tid-net svg { width:100%; height:100%; }
  .tid-ic-s { width:20px; height:20px; }
  .tid-ic-s .ph { font-size:9px; }
  .tid-ic-s .tid-net { right:-4px; bottom:-3px; width:11px; height:11px; border-width:1px; }
  .tab { display:inline-flex; align-items:center; gap:9px; }
  .tab .tid-chain { font-size:11px; font-weight:400; opacity:.7; margin-left:-3px; }
  .tid-text { display:flex; flex-wrap:wrap; align-items:center; gap:2px 10px; min-width:0; }
  .tid-copy { all:unset; cursor:pointer; box-sizing:border-box; display:inline-flex; align-items:center; gap:6px; min-height:26px; padding:2px 8px; border:1px solid color-mix(in srgb,currentColor 25%,transparent); border-radius:8px; font:12px/1.4 ui-monospace,Consolas,monospace; white-space:nowrap; opacity:.85; }
  .tid-copy:hover { opacity:1; }
  .tid-copy:focus-visible { outline:2px solid currentColor; outline-offset:2px; }
  .tid-copy.full { white-space:normal; word-break:break-all; user-select:all; }
  .tid-copy.done { color:#1D9E75; border-color:#1D9E75; opacity:1; }`;
  document.head.appendChild(css);

  const COPY = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.5"/><path d="M10.5 3v-.5A1.5 1.5 0 0 0 9 1H3.5A1.5 1.5 0 0 0 2 2.5V8a1.5 1.5 0 0 0 1.5 1.5H4"/></svg>';
  const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  /* по клику копируется полный адрес; если браузер не даёт буфер, адрес раскрывается для выделения вручную */
  function copyButton(address) {
    const b = node("button", "tid-copy"), label = node("span"), short = address.slice(0, 6) + "…" + address.slice(-4);
    const idle = () => { label.textContent = short; b.classList.remove("done"); };
    b.type = "button"; b.title = address + " — click to copy"; b.setAttribute("aria-label", "Copy contract address " + address);
    idle(); b.appendChild(label); b.insertAdjacentHTML("beforeend", COPY);
    let timer = 0;
    const manual = () => { b.classList.add("full"); label.textContent = address; getSelection().selectAllChildren(label); };
    b.onclick = () => {
      if (!navigator.clipboard) return manual();
      navigator.clipboard.writeText(address).then(() => {
        b.classList.remove("full"); b.classList.add("done"); label.textContent = "Copied ✓";
        clearTimeout(timer); timer = setTimeout(idle, 1500);
      }, manual);
    };
    return b;
  }

  /* пока картинки нет или она не загрузилась, видны первые буквы символа */
  function iconBox(token, { withNet = true } = {}) {
    const net = NETS[token.chain] || NETS.robinhood;
    const box = node("span", "tid-ic"); if (withNet) box.title = "Network: " + net.name;
    box.appendChild(node("span", "ph", token.symbol.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase()));
    const img = node("img"); img.alt = "";
    img.onload = () => { box.firstChild.hidden = true; box.firstChild.style.display = "none"; };
    img.onerror = () => img.remove();
    img.src = "/api/icon?key=" + encodeURIComponent(token.key);
    box.appendChild(img);
    if (!withNet) return box;
    const badge = node("span", "tid-net"); badge.setAttribute("role", "img"); badge.setAttribute("aria-label", "Network: " + net.name);
    badge.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true">' + net.mark + "</svg>";
    box.appendChild(badge);
    return box;
  }

  /* название, обозреватель и значок сети: для токенов, которых нет на сайте (offsite.js) */
  window.tokenNet = (chain) => NETS[chain] || NETS.robinhood;
  window.tokenChainName = (chain) => (NETS[chain] || NETS.robinhood).name;
  /* у токенов с одинаковым символом в разных сетях (например, два BELL) на кнопке подписана сеть */
  window.tokenTabNets = (box, list) => {
    const seen = {};
    list.forEach((t) => { seen[t.symbol] = (seen[t.symbol] || 0) + 1; });
    box.querySelectorAll(".tab").forEach((b, i) => {
      const t = list[i]; if (!t) return;
      const name = (NETS[t.chain] || NETS.robinhood).name.replace(" Chain", "");
      b.title = t.symbol + " · " + name;
      if (seen[t.symbol] > 1) b.appendChild(node("small", "tid-chain", name));
    });
  };
  /* страница кошелька в обозревателе сети токена */
  window.tokenExplorer = (chain, address) => (NETS[chain] || NETS.robinhood).explorer + address;
  /* та же иконка в уменьшенном виде перед символом на кнопке выбора токена */
  window.tokenTabIcon = (token) => {
    const box = iconBox(token);
    box.classList.add("tid-ic-s");
    box.firstChild.setAttribute("aria-hidden", "true"); // буквы-заглушка не должны попадать в название кнопки
    return box;
  };
  /* только картинка токена, без значка сети: для строки «Ещё в токенах» в окне кошелька */
  window.tokenIcon = (token) => {
    const box = iconBox(token, { withNet: false });
    box.firstChild.setAttribute("aria-hidden", "true");
    return box;
  };
  window.tokenId = (token, title) => {
    const root = node("div", "tid"), text = node("div", "tid-text");
    text.append(title, copyButton(token.address));
    root.append(iconBox(token), text);
    return root;
  };
})();
