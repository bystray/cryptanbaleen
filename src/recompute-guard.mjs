// Сравнение пересчёта с тем, что в базе, и решение, можно ли записывать. Без сети и базы.
// Считается существенность изменений, а не их число: у токенов, где торгуют через роутеры, сдвигается почти каждый
// кошелёк, но на копейки. Это ожидаемо и не повод отказывать; отказ — когда пропадают строки или сдвиги заметны.
export const MATERIAL_USD = 50;     // сдвиг реализованного результата, считающийся заметным
export const MATERIAL_REM = 0.01;   // доля остатка позиции, сдвиг больше которой заметен
export const MATERIAL_SHARE = 0.02; // доля кошельков с заметным сдвигом, выше которой запись отклоняется

const num = (x) => (x == null ? 0 : Number(x));

export function compareRows(oldRows, newRows) {
  const old = new Map(oldRows.map((r) => [r.wallet, r]));
  const seen = new Set();
  const diffs = [];
  let same = 0, added = 0;
  for (const r of newRows) {
    seen.add(r.wallet);
    const o = old.get(r.wallet);
    if (!o) { added++; continue; }
    const dRealized = num(r.realized_usd) - num(o.realized_usd), dRemaining = num(r.remaining) - num(o.remaining);
    const entryChanged = (r.entry_usd == null) !== (o.entry_usd == null) || (r.entry_usd != null && Math.abs(num(r.entry_usd) - num(o.entry_usd)) > 1e-12 * Math.max(1, Math.abs(num(o.entry_usd))));
    if (Math.abs(dRealized) > 0.005 || Math.abs(dRemaining) > 1e-6 * Math.max(1, num(o.remaining)) || entryChanged) {
      const material = Math.abs(dRealized) > MATERIAL_USD || Math.abs(dRemaining) > MATERIAL_REM * Math.max(1, num(o.remaining));
      diffs.push({ wallet: r.wallet, dRealized, dRemaining, entryOld: o.entry_usd, entryNew: r.entry_usd, material });
    } else same++;
  }
  const goneList = [...old.keys()].filter((w) => !seen.has(w));
  return { same, added, gone: goneList.length, goneList, diffs, material: diffs.filter((d) => d.material).length };
}

/**
 * Причина отказа от записи или null. expected — адреса, которым пропасть из позиций правильно (служебные контракты запуска,
 * которые расчёт теперь не считает держателями): их исчезновение не повод для отказа.
 */
export function refusal(oldSize, newSize, cmp, expected = []) {
  const ok = new Set(expected.map((a) => a.toLowerCase()));
  const lost = cmp.goneList.filter((w) => !ok.has(w.toLowerCase()));
  if (lost.length) return "пропали кошельки: " + lost.length;
  if (newSize < oldSize - cmp.gone) return "строк стало меньше: " + oldSize + " → " + newSize;
  if (oldSize > 0 && cmp.material > oldSize * MATERIAL_SHARE) return "заметно изменились " + cmp.material + " из " + oldSize + " кошельков (больше " + MATERIAL_SHARE * 100 + " %)";
  return null;
}
