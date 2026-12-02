// Правила меток без обращений к странице и серверу: категории, выбор метки кошелька и список подписанных кошельков схемы.

/** [ключ, название, цвет значка]. Порядок — как в списке выбора. */
export const CATEGORIES = [
  ["mine", "Мой", "#e6b400"], ["friend", "Знакомый", "#378ADD"], ["team", "Команда токена", "#7C3AED"], ["watch", "Наблюдение (winrate)", "#B86E00"],
  ["bot", "Бот", "#888780"],
  ["service", "Биржа или сервис", "#0F6E56"], ["suspect", "Подозрительный", "#E24B4A"], ["profile", "Профиль в соцсети", "#D4537E"], ["other", "Другое", "#5F5E5A"],
];
export const categoryName = (key) => CATEGORIES.find((c) => c[0] === key)?.[1] ?? "Другое";
export const categoryColor = (key) => CATEGORIES.find((c) => c[0] === key)?.[2] ?? "#5F5E5A";

const best = (list, wallet, token) => list.find((l) => l.wallet === wallet && l.token === token) ?? list.find((l) => l.wallet === wallet && l.token == null) ?? null;
/** Метки кошелька в этом токене: своя и открытая. Метка на токен важнее метки на все токены. */
export const pickLabels = (data, wallet, token) => ({ own: best(data?.own ?? [], wallet, token), open: best(data?.shared ?? [], wallet, token) });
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
