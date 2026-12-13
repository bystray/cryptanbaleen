// Частое обновление токенов, в которых у администратора есть позиция (остаток > 0 на его отмеченных кошельках).
// Остальные токены по-прежнему дочитывает таймер раз в 10 минут (/api/refresh-all). Расчёт идёт через jobs, поэтому
// виден в журнале (source = timer, повторно запущенный токен не считается дважды), а ошибка одного токена очередь не останавливает.
import { mineSummary } from "./my-wallets.mjs";

/** Ключи токенов с позицией у владельцев, в порядке убывания стоимости позиции (без цены — в конце). */
export async function heldKeys({ owners, lists, tokens, store }) {
  const value = new Map();
  for (const owner of owners) {
    const addrs = (await lists(owner)).map((w) => w.wallet);
    if (!addrs.length) continue;
    const { tokens: held } = await mineSummary(addrs, tokens, store, { hidden: true });
    for (const [key, v] of Object.entries(held)) value.set(key, (value.get(key) ?? 0) + (v.value ?? 0));
  }
  return [...value.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
}

/**
 * Цикл: раз в everyMs (после окончания прошлого прохода) обновляет токены с позицией по одному.
 * Ошибка (чаще всего 429) — остаток прохода пропускается, пауза удваивается до maxMs, первый успех возвращает everyMs.
 * Идущее «Update all» не прерывается и не дублируется: проход откладывается (busy).
 */
export function makeHeldRefresh({ jobs, tokens, store, owners, lists, busy = () => false, skip = () => false, everyMs = 60_000, maxMs = 300_000, log = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null, stopped = true, halted = false, wait = everyMs;
  const st = { running: false, lastAt: null, lastMs: null, keys: [], failed: [], waitMs: everyMs };
  async function pass() {
    if (busy()) return;
    st.running = true;
    const t0 = Date.now();
    try {
      st.keys = await heldKeys({ owners: owners(), lists, tokens: tokens(), store });
      st.failed = [];
      for (const key of st.keys) {
        if (halted) break;
        if (await skip(key)) continue;
        try { await jobs.start(key, { source: "timer" }); wait = everyMs; }
        catch (e) {
          st.failed.push({ key, error: String(e.message || e).slice(0, 200) });
          wait = Math.min(maxMs, wait * 2);
          break; // источник просит паузу: остальное в следующем проходе
        }
      }
    } catch (e) { log(JSON.stringify({ held_refresh_error: String(e.message || e) })); wait = Math.min(maxMs, wait * 2); }
    st.running = false; st.lastAt = Date.now(); st.lastMs = st.lastAt - t0; st.waitMs = wait;
  }
  function schedule() { if (!stopped) timer = setTimer(async () => { await pass(); schedule(); }, wait); timer?.unref?.(); }
  return {
    start() { if (!stopped) return; stopped = false; halted = false; wait = everyMs; schedule(); },
    stop() { stopped = true; halted = true; clearTimer(timer); },
    pass,
    state: () => ({ ...st }),
  };
}
