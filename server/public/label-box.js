// Блок «Метка» в окне кошелька: показывает свою и открытую метку, форма — добавить, изменить, удалить.
// Свою метку может завести любой вошедший; открывает метку для всех только администратор.
import { loadLabels, saveLabel, deleteLabel, pickLabels, labelPeople, CATEGORIES, categoryName, categoryColor } from "/labels.js";

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

function ensureCss() {
  if (document.getElementById("label-box-css")) return;
  const st = document.createElement("style");
  st.id = "label-box-css";
  st.textContent = `
.lb:empty { display: none; }
.lb { display: grid; gap: 8px; font-size: 13px; color: var(--text-secondary, #454c58); }
.lb-row { display: grid; gap: 4px; padding: 8px 12px; border: 1px solid var(--border, #e3e6eb); border-radius: 10px; }
.lb-top { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.lb-dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.lb-name { font-weight: 600; color: var(--text-primary, #15181d); font-size: 14px; overflow-wrap: anywhere; }
.lb-tag { font-size: 11px; padding: 0 6px; border: 1px solid var(--border-strong, #c9cfd8); border-radius: 999px; color: var(--text-muted, #6a7280); white-space: nowrap; }
.lb-note { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-secondary, #454c58); }
.lb-row a { color: var(--accent, #2f6bff); overflow-wrap: anywhere; }
.lb-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
.lb button, .lb-add { all: unset; cursor: pointer; padding: 2px 10px; border: 1px solid var(--border-strong, #c9cfd8); border-radius: 999px; font-size: 12px; color: var(--text-primary, #15181d); }
.lb button:hover, .lb-add:hover { border-color: var(--accent, #2f6bff); }
.lb button:focus-visible { outline: 2px solid var(--accent, #2f6bff); outline-offset: 2px; }
.lb button.primary { background: var(--accent, #2f6bff); border-color: var(--accent, #2f6bff); color: #fff; }
.lb button.danger { color: var(--sell, #E24B4A); }
.lb-form { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--accent, #2f6bff); border-radius: 10px; }
.lb-form label { display: grid; gap: 2px; font-size: 12px; color: var(--text-muted, #6a7280); }
.lb-form input[type=text], .lb-form select, .lb-form textarea { font: inherit; font-size: 14px; padding: 6px 8px; border: 1px solid var(--border-strong, #c9cfd8); border-radius: 8px; background: var(--surface-1, #fff); color: var(--text-primary, #15181d); width: 100%; min-width: 0; }
.lb-form textarea { min-height: 64px; resize: vertical; }
.lb-form .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; }
.lb-form .chk { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-primary, #15181d); }
.lb-err { color: var(--sell, #E24B4A); min-height: 1em; }
.lb-hint { color: var(--text-muted, #6a7280); font-size: 12px; margin: 0; }
`;
  document.head.appendChild(st);
}

const scopeText = (l, symbol) => (l.token ? "only " + symbol : "for all tokens");
const hostOf = (href) => { try { return new URL(href).host; } catch { return href; } };

/**
 * Блок меток кошелька wallet в токене key (symbol — для подписей). Сам загружает данные и перерисовывается при изменениях.
 * readOnly — только просмотр (страница «Позиции»): без кнопок, без приглашения войти, а без меток блок пуст.
 */
export function labelBox(wallet, key, symbol, { readOnly = false } = {}) {
  ensureCss();
  const box = el("div", "lb");
  let editing = false;

  function row(l, kind, data) {
    const r = el("div", "lb-row"), top = el("div", "lb-top"), dot = el("i", "lb-dot");
    dot.style.background = categoryColor(l.category);
    top.append(dot, el("span", "lb-name", l.name), el("span", "lb-tag", categoryName(l.category)));
    if (l.public) top.append(el("span", "lb-tag", "shared"));
    top.append(el("span", "lb-tag", scopeText(l, symbol)));
    const acts = el("div", "lb-acts");
    if (kind === "own" && !readOnly) { const b = el("button", null, "Edit"); b.type = "button"; b.onclick = () => { editing = true; draw(); }; acts.append(b); }
    if (kind === "open" && data.admin && !readOnly) {
      const b = el("button", "danger", "Remove for everyone"); b.type = "button";
      b.onclick = async () => { b.disabled = true; try { await deleteLabel({ wallet, token: l.token, open: true }); } catch (e) { alert(e.message); b.disabled = false; } };
      acts.append(b);
    }
    top.append(acts);
    r.append(top);
    if (l.note) r.append(el("p", "lb-note", l.note));
    if (l.profile && /^https:\/\//.test(l.profile)) { const a = el("a", null, "Profile: " + hostOf(l.profile) + l.profile.replace(/^https:\/\/[^/]+/, "").replace(/^\/(profile|u)\//, "/")); a.href = l.profile; a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; a.title = l.profile; r.append(a, " "); }
    if (l.link && /^https:\/\//.test(l.link)) { const a = el("a", null, hostOf(l.link)); a.href = l.link; a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; a.title = l.link; r.append(a); }
    return r;
  }

  function form(existing, data) {
    const f = el("form", "lb-form"), err = el("div", "lb-err"), mk = (label, input) => { const l = el("label", null, label); l.append(input); return l; };
    err.setAttribute("role", "alert");
    const name = el("input"); name.type = "text"; name.maxLength = 40; name.required = true; name.value = existing?.name ?? ""; name.autocomplete = "off";
    const cat = el("select"); for (const [k, n] of CATEGORIES) { const o = el("option", null, n); o.value = k; cat.append(o); } cat.value = existing?.category ?? "other";
    const scope = el("select"); for (const [v, t] of [["", "For all tokens"], [key, "Only " + symbol]]) { const o = el("option", null, t); o.value = v; scope.append(o); }
    scope.value = existing?.token ?? "";
    const note = el("textarea"); note.maxLength = 500; note.value = existing?.note ?? "";
    const link = el("input"); link.type = "text"; link.maxLength = 300; link.placeholder = "https://…"; link.value = existing?.link ?? ""; link.autocomplete = "off";
    const profile = el("input"); profile.type = "text"; profile.maxLength = 300; profile.placeholder = "https://fomo.family/profile/…"; profile.value = existing?.profile ?? ""; profile.autocomplete = "off";
    f.append(mk("Name (required)", name), el("div", "two"), mk("Note", note), mk("Social profile", profile), mk("Source link", link));
    f.children[1].append(mk("Category", cat), mk("Applies to", scope));
    /* выбор человека подставляет имя, категорию и ссылку; очистка поля возвращает то, что было */
    const people = labelPeople(data, wallet);
    let person = null, before = null;
    if (people.length) {
      person = el("input"); person.type = "text"; person.autocomplete = "off"; person.placeholder = "New person — or type to find one";
      const dl = el("datalist"); dl.id = "lb-people"; person.setAttribute("list", dl.id);
      for (const p of people) { const o = el("option"); o.value = p.title; dl.append(o); }
      const field = mk("Person", person); field.append(dl); f.prepend(field);
      person.oninput = () => {
        const p = people.find((x) => x.title === person.value);
        if (p) before ??= { name: name.value, category: cat.value, profile: profile.value };
        const v = p ?? (person.value ? null : before);
        if (!v) return;
        name.value = v.name; cat.value = v.category; profile.value = v.profile;
        if (!p) before = null;
        cat.dispatchEvent(new Event("change"));
      };
    }
    let open = null;
    if (data.admin) {
      const c = el("label", "chk"); open = el("input"); open.type = "checkbox"; open.checked = !!existing?.public;
      c.append(open, el("span", null, "Open to everyone signed in"));
      f.append(c, el("p", "lb-hint", "Everyone signed in sees a public label. \"Mine\" cannot be made public; \"Suspicious\" and \"Social profile\" need a link."));
      const sync = () => { open.disabled = cat.value === "mine"; if (open.disabled) open.checked = false; }; cat.onchange = sync; sync();
    } else f.append(el("p", "lb-hint", "Only you see a personal label."));
    const acts = el("div", "lb-acts"), save = el("button", "primary", "Save"), cancel = el("button", null, "Cancel");
    save.type = "submit"; cancel.type = "button";
    acts.style.marginLeft = "0"; acts.append(save, cancel);
    if (existing) { const del = el("button", "danger", "Delete"); del.type = "button"; del.onclick = async () => {
      del.disabled = true;
      try { await deleteLabel({ wallet, token: existing.token }); editing = false; } catch (e) { err.textContent = e.message; del.disabled = false; }
    }; acts.append(del); }
    cancel.onclick = () => { editing = false; draw(); };
    f.onsubmit = async (e) => {
      e.preventDefault(); err.textContent = ""; save.disabled = true;
      const token = scope.value || null;
      try {
        await saveLabel({ wallet, token, name: name.value, category: cat.value, note: note.value, link: link.value, profile: profile.value, public: !!open?.checked });
        if (existing && existing.token !== token) await deleteLabel({ wallet, token: existing.token }); // область изменилась: старая запись уходит
        editing = false;
      } catch (x) { err.textContent = x.message; save.disabled = false; }
    };
    f.append(err, acts);
    queueMicrotask(() => (person && !existing ? person : name).focus());
    return f;
  }

  let data = null;
  function draw() {
    box.replaceChildren();
    if (!data) return;
    if (!data.signedIn) {
      if (readOnly) return;
      const p = el("p", "lb-hint"), a = el("a", null, "Sign in with wallet"); a.href = "/me";
      p.append("Labels: ", a, " — then you can label this wallet here. Only you see your labels" + (data.failed ? "" : ", while labels made public by the admin are visible to everyone signed in") + ".");
      box.append(p);
      return;
    }
    const { own, open } = pickLabels(data, wallet, key);
    if (editing && !readOnly) { box.append(form(own, data)); return; }
    if (own) box.append(row(own, "own", data));
    if (open) box.append(row(open, "open", data));
    if (!own && !readOnly) { const b = el("button", "lb-add", "+ Label"); b.type = "button"; b.onclick = () => { editing = true; draw(); }; box.append(b); }
  }
  const refresh = async () => { data = await loadLabels(); if (box.isConnected || !box.parentNode) draw(); };
  const onChange = () => { if (!document.body.contains(box)) { window.removeEventListener("labels:change", onChange); return; } refresh(); };
  window.addEventListener("labels:change", onChange);
  refresh();
  return box;
}
