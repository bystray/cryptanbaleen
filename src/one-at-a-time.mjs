// Очередь на одно место. Расчёт токена Solana читает в память все его транзакции: два крупных разом
// переполняют кучу node, и падает вся служба (2026-12-10: THUS вместе с OPEQ). Поэтому они идут по одному.

export function makeQueue({ pollMs = 1000, now = Date.now } = {}) {
  let tail = Promise.resolve(), waiting = 0, since = null;
  /** onWait() — место занято; cancelled() — снятая задача перестаёт ждать и в очередь за собой никого не пропускает вперёд. */
  async function run(fn, { onWait = () => {}, cancelled = () => false } = {}) {
    const prev = tail;
    let release;
    const mine = new Promise((r) => { release = r; });
    tail = Promise.all([prev, mine]);
    const queued = since != null || waiting > 0;
    waiting++;
    let timer;
    try {
      if (queued) onWait();
      await Promise.race([prev, new Promise((_, reject) => { timer = setInterval(() => { if (cancelled()) reject(Object.assign(new Error("cancelled by the admin"), { cancelled: true })); }, pollMs); })]);
    } catch (e) { release(); throw e; } finally { clearInterval(timer); waiting--; }
    since = now();
    try { return await fn(); } finally { since = null; release(); }
  }
  /** Сколько секунд идёт текущий расчёт; 0 — место свободно. */
  const busySec = () => (since == null ? 0 : (now() - since) / 1000);
  return { run, busySec };
}
