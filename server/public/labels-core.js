// Правила меток без обращений к странице и серверу: категории, выбор метки кошелька и список подписанных кошельков схемы.

/** [ключ, название, цвет значка]. Порядок — как в списке выбора. */
export const CATEGORIES = [
  ["mine", "Mine", "#e6b400"], ["friend", "Acquaintance", "#378ADD"], ["team", "Team (token)", "#7C3AED"], ["watch", "Watch (winrate)", "#B86E00"],
  ["bot", "Bot", "#888780"],
  ["service", "Exchange or service", "#0F6E56"], ["suspect", "Suspicious", "#E24B4A"], ["profile", "Social profile", "#D4537E"], ["other", "Other", "#5F5E5A"],
];
export const categoryName = (key) => CATEGORIES.find((c) => c[0] === key)?.[1] ?? "Other";
export const categoryColor = (key) => CATEGORIES.find((c) => c[0] === key)?.[2] ?? "#5F5E5A";

const best = (list, wallet, token) => list.find((l) => l.wallet === wallet && l.token === token) ?? list.find((l) => l.wallet === wallet && l.token == null) ?? null;
/** Метки кошелька в этом токене: своя и открытая. Метка на токен важнее метки на все токены. */
export const pickLabels = (data, wallet, token) => ({ own: best(data?.own ?? [], wallet, token), open: best(data?.shared ?? [], wallet, token) });
/**
 * Люди из меток (свои и открытые) для выбора в форме метки: [{ title, name, category, profile, wallets }], по алфавиту.
 * Группы те же, что в разделе «Кошельки»: одна ссылка на профиль — один человек; метка без ссылки присоединяется по имени.
 * wallet — кошелёк, которому ставят метку: он не считается. title — строка списка, у каждого человека своя.
 */
export function labelPeople(data, wallet = null) {
  return groupPeople(data, wallet).map(({ addrs, ...p }) => p);
}
/** Те же люди, что в labelPeople, но с адресами их кошельков (addrs): для режима «смотреть как». */
export const viewAsPeople = (data) => groupPeople(data, null);

function groupPeople(data, wallet) {
  const labels = [...(data?.own ?? []), ...(data?.shared ?? [])].filter((l) => l.wallet !== wallet);
  const profKey = (l) => "p:" + l.profile.toLowerCase().replace(/\/$/, ""), nameKey = (l) => l.name.trim().toLowerCase();
  const byName = new Map(), groups = new Map();
  for (const l of labels) if (l.profile && !byName.has(nameKey(l))) byName.set(nameKey(l), profKey(l));
  for (const l of labels) {
    const k = l.profile ? profKey(l) : byName.get(nameKey(l)) ?? "n:" + nameKey(l);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(l);
  }
  const seen = new Set();
  return [...groups.values()].map((list) => {
    const main = list.find((l) => l.profile) ?? list[0], n = new Set(list.map((l) => l.wallet)).size;
    return { name: main.name, category: main.category, profile: main.profile || "", wallets: n, addrs: [...new Set(list.map((l) => l.wallet))] };
  }).sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
    const base = p.name + " · " + p.wallets + (p.wallets > 1 ? " wallets" : " wallet") + (p.profile ? " · " + p.profile.replace(/^https:\/\/(www\.)?/, "") : "");
    let title = base;
    for (let i = 2; seen.has(title); i++) title = base + " (" + i + ")";
    seen.add(title);
    return { title, ...p };
  });
}

/** Метка для показа на схеме: своя важнее открытой. */
export function shownLabel(data, wallet, token) {
  const { own, open } = pickLabels(data, wallet, token);
  return own ?? open;
}

/**
 * Подписанные кошельки схемы: reg — реестр фигур [{a: адрес, pct, type, key}], один кошелёк один раз, от крупных к мелким.
 * Без входа или без меток список пуст.
 */
export function labeledWallets(reg, data, token) {
  if (!data?.signedIn) return [];
  const seen = new Map();
  for (const hit of reg) {
    if (seen.has(hit.a)) continue;
    const label = shownLabel(data, hit.a, token);
    if (label) seen.set(hit.a, { hit, label });
  }
  return [...seen.values()].sort((a, b) => b.hit.pct - a.hit.pct);
}

/** Число подписанных кошельков по категориям, в порядке списка категорий: [[ключ, число]]. */
export function categoryCounts(list) {
  const n = new Map();
  for (const { label } of list) n.set(label.category, (n.get(label.category) ?? 0) + 1);
  return CATEGORIES.map((c) => [c[0], n.get(c[0]) ?? 0]).filter((x) => x[1] > 0);
}

/** Подпись плашки: первые три категории по одному слову, «Команда 2 · Биржа 1 · Бот 1 …». */
export function categorySummary(counts, max = 3) {
  const text = counts.slice(0, max).map(([k, n]) => categoryName(k).split(" ")[0] + " " + n).join(" · ");
  return counts.length > max ? text + " …" : text;
}
