// Оценка первого расчёта токена Solana до его запуска: сколько транзакций за всю жизнь и за окно и сколько это займёт.
// Для этого читается полный список подписей: он быстрый и потом не читается заново (сохраняется на диск).
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { customRpc, listSignatures, makeSolana } from "./solana-load.mjs";
import { nullProgress } from "./jobs.mjs";

/** Окна, которые предлагаются вместо всей истории, дни. */
export const WINDOWS = [30, 7];
/** Дольше этого (по верхней оценке всей истории) расчёт сам не начинается: администратор выбирает окно. */
export const ASK_SEC = 15 * 60;

/* транзакций в секунду [медленно, быстро]. Свой узел: замерено по журналу задач 2026-12-10 (340–500/с);
   без него — официальный узел и publicnode, оценка грубая и не замерялась */
export const RATE = { own: [250, 500], free: [1, 5] };
/* балансы, расчёт и запись после загрузки */
export const TAIL = [15, 90];

/** Сколько транзакций расчёт выдерживает по памяти: на полной истории 3,5 ГБ кучи кончились около 690 тыс. (2026-12-11). */
export const maxTx = () => +process.env.BALEEN_SOL_MAX_TX || 400_000;

/** Транзакций в выбранном окне: mode all — вся история, first — первые days дней, last — последние days дней. */
export function selectionTx(est, mode, days) {
  if (mode === "all" || !est.days) return est.total;
  const part = mode === "first" ? est.days.slice(0, days) : est.days.slice(-days);
  return part.reduce((s, n) => s + n, 0);
}

/** [от, до] секунд на расчёт при таком числе транзакций. */
export function etaSeconds(tx, own = !!customRpc()) {
  const [slow, fast] = own ? RATE.own : RATE.free;
  return [Math.round(tx / fast) + TAIL[0], Math.round(tx / slow) + TAIL[1]];
}

/** { started (сек первой подписи), total, windows: { дни: транзакций }, days: [транзакций за каждые сутки с запуска] } — считаются только успешные транзакции. */
export function countSignatures(list, nowSec = Date.now() / 1000) {
  const good = list.filter((s) => !s.err);
  const windows = Object.fromEntries(WINDOWS.map((d) => [d, good.filter((s) => s.blockTime >= nowSec - d * 86400).length]));
  const started = list.find((s) => s.blockTime > 0)?.blockTime ?? null;
  const days = started == null ? [] : new Array(Math.max(1, Math.floor((nowSec - started) / 86400) + 1)).fill(0);
  if (days.length) for (const s of good) days[Math.min(days.length - 1, Math.max(0, Math.floor((s.blockTime - started) / 86400)))]++;
  return { started, total: good.length, windows, days };
}

export async function estimateSolana(mint, { progress = nullProgress(), list = listSignatures, sol = null } = {}) {
  mkdirSync(fileURLToPath(new URL("../data/solana/", import.meta.url)), { recursive: true });
  return countSignatures(await list(sol ?? makeSolana(), mint, { progress }));
}

/** Данные для карточки: транзакции и время по каждому варианту (0 дней — вся история). */
export function planView(est) {
  const options = [[0, est.total], ...WINDOWS.map((d) => [d, est.windows[d]])]
    /* окно, в которое попадает вся история, ничего не отрезает */
    .filter(([days, tx]) => !days || tx < est.total)
    .map(([days, tx]) => ({ days, tx, eta: etaSeconds(tx) }));
  return options;
}

export const isHeavy = (est) => etaSeconds(est.total)[1] > ASK_SEC || est.total > maxTx();
