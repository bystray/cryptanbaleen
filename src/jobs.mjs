// Журнал задач: расчёты токенов и поиск настроек с этапами и ходом (db/migrations/002_jobs.sql).
// Задача пишется в базу, поэтому видно, на каком она этапе, сколько сделано и чем кончилась, а перезапуск сервиса
// не теряет её: при старте идущие задачи помечаются прерванными и ставятся заново, расчёт продолжает по своим кэшам.
// Без Postgres (режим sqlite, тесты) журнал живёт в памяти процесса с теми же методами.

export class CancelledError extends Error {
  constructor() { super("cancelled by the admin"); this.cancelled = true; }
}

const now = () => new Date().toISOString();
const ACTIVE = new Set(["queued", "running"]);
/* задачи не расчёта токена: поиск настроек и анализ создателя (dev) — в «последний расчёт токена» не входят */
const SIDE_KINDS = new Set(["discover", "dev"]);
const JOB_COLS = ["kind", "token_key", "address", "status", "source", "requested_by", "started_at", "finished_at", "heartbeat_at", "stage", "resumed_from", "attempt", "result", "error"];
const STEP_COLS = ["status", "done", "total", "unit", "note", "started_at", "finished_at", "updated_at"];

/** Журнал в памяти: для режима sqlite и тестов. */
export function makeMemoryJournal() {
  const jobs = new Map(); // id → { ...job, steps: Map }
  let seq = 0;
  const view = (j) => j && ({ ...j, steps: [...j.steps.values()].sort((a, b) => a.seq - b.seq).map((s) => ({ ...s })) });
  return {
    kind: "memory",
    async create(job) {
      const id = ++seq;
      jobs.set(id, { id, status: "running", source: "admin", attempt: 1, created_at: now(), started_at: now(), heartbeat_at: now(), stage: null,
        cancel_requested_at: null, result: null, error: null, finished_at: null, resumed_from: null, requested_by: null, token_key: null, address: null, ...job, steps: new Map() });
      return id;
    },
    async plan(id, steps) {
      const j = jobs.get(id); if (!j) return;
      steps.forEach(([key, label, unit], i) => { if (!j.steps.has(key)) j.steps.set(key, { key, label, unit: unit ?? null, seq: i, status: "pending", done: null, total: null, note: null, started_at: null, finished_at: null, updated_at: null }); });
    },
    async step(id, key, patch) {
      const j = jobs.get(id); if (!j) return;
      const s = j.steps.get(key) ?? { key, label: patch.label ?? key, seq: j.steps.size, status: "pending", unit: null, done: null, total: null, note: null, started_at: null, finished_at: null };
      j.steps.set(key, { ...s, ...patch, updated_at: now() });
    },
    async update(id, patch) { const j = jobs.get(id); if (j) Object.assign(j, patch); },
    async get(id) { return view(jobs.get(+id)); },
    async list({ limit = 50 } = {}) { return [...jobs.values()].sort((a, b) => b.id - a.id).slice(0, limit).map(view); },
    async lastByToken({ kind = null } = {}) {
      const out = {};
      for (const j of [...jobs.values()].sort((a, b) => a.id - b.id)) if (j.token_key && (kind ? j.kind === kind : !SIDE_KINDS.has(j.kind))) out[j.token_key] = view(j);
      return out;
    },
    async cancelRequested(id) { return !!jobs.get(id)?.cancel_requested_at; },
    async requestCancel(id) {
      const j = jobs.get(+id);
      if (!j || !ACTIVE.has(j.status)) return false;
      j.cancel_requested_at = now();
      return true;
    },
    async interruptActive() {
      const out = [];
      for (const j of jobs.values()) if (ACTIVE.has(j.status)) { Object.assign(j, { status: "interrupted", finished_at: now(), error: "interrupted by a service restart" }); out.push(view(j)); }
      return out;
    },
    async prune() { return 0; },
  };
}

/** Журнал в Postgres (схема baleen), sql — клиент vendor/postgres. */
export function makePgJournal(sql) {
  const withSteps = async (rows) => {
    if (!rows.length) return [];
    const steps = await sql`select job_id, seq, key, label, status, done, total, unit, note, started_at, finished_at, updated_at
      from baleen.job_steps where job_id = any(${rows.map((r) => r.id)}::bigint[]) order by job_id, seq`;
    const by = new Map(rows.map((r) => [r.id, []]));
    for (const s of steps) by.get(s.job_id)?.push(s);
    return rows.map((r) => ({ ...r, steps: by.get(r.id) ?? [] }));
  };
  const JOB_SELECT = sql`id, kind, token_key, address, status, source, requested_by, created_at, started_at, finished_at, heartbeat_at, stage,
    cancel_requested_at, resumed_from, attempt, result, error`;
  return {
    kind: "pg",
    async create(job) {
      const r = { status: "running", source: "admin", attempt: 1, started_at: now(), heartbeat_at: now(), ...job };
      const [{ id }] = await sql`insert into baleen.jobs (kind, token_key, address, status, source, requested_by, started_at, heartbeat_at, resumed_from, attempt)
        values (${r.kind}, ${r.token_key ?? null}, ${r.address ?? null}, ${r.status}, ${r.source}, ${r.requested_by ?? null}, ${r.started_at}, ${r.heartbeat_at},
          ${r.resumed_from ?? null}, ${r.attempt}) returning id`;
      return id;
    },
    async plan(id, steps) {
      for (const [i, [key, label, unit]] of steps.entries())
        await sql`insert into baleen.job_steps (job_id, seq, key, label, unit) values (${id}, ${i}, ${key}, ${label}, ${unit ?? null}) on conflict do nothing`;
    },
    async step(id, key, patch) {
      const p = { ...patch, updated_at: now() };
      const upd = Object.fromEntries(STEP_COLS.filter((c) => p[c] !== undefined).map((c) => [c, p[c]]));
      if (patch.label) upd.label = patch.label;
      const [{ seq }] = await sql`select coalesce(max(seq) + 1, 0)::int as seq from baleen.job_steps where job_id = ${id}`;
      const row = { job_id: id, seq, key, label: patch.label ?? key, ...upd };
      await sql`insert into baleen.job_steps ${sql(row)} on conflict (job_id, key) do update set ${sql(upd)}`;
    },
    async update(id, patch) {
      const upd = {};
      for (const c of JOB_COLS) if (patch[c] !== undefined) upd[c] = c === "result" && patch[c] != null ? sql.json(patch[c]) : patch[c];
      if (!Object.keys(upd).length) return;
      await sql`update baleen.jobs set ${sql(upd)} where id = ${id}`;
    },
    async get(id) {
      const rows = await sql`select ${JOB_SELECT} from baleen.jobs where id = ${+id}`;
      return (await withSteps(rows))[0] ?? null;
    },
    async list({ limit = 50 } = {}) {
      return withSteps(await sql`select ${JOB_SELECT} from baleen.jobs order by id desc limit ${limit}`);
    },
    /** Последняя задача расчёта каждого токена: карточка показывает, идёт ли расчёт, на каком этапе, чем кончился. */
    async lastByToken({ kind = null } = {}) {
      const rows = kind
        ? await sql`select distinct on (token_key) ${JOB_SELECT} from baleen.jobs where token_key is not null and kind = ${kind} order by token_key, id desc`
        : await sql`select distinct on (token_key) ${JOB_SELECT} from baleen.jobs where token_key is not null and kind <> all(${[...SIDE_KINDS]}::text[]) order by token_key, id desc`;
      return Object.fromEntries((await withSteps(rows)).map((j) => [j.token_key, j]));
    },
    async cancelRequested(id) {
      const [r] = await sql`select cancel_requested_at from baleen.jobs where id = ${id}`;
      return !!r?.cancel_requested_at;
    },
    async requestCancel(id) {
      const r = await sql`update baleen.jobs set cancel_requested_at = now() where id = ${+id} and status in ('queued', 'running') returning id`;
      return r.length > 0;
    },
    /** При старте процесса: все идущие задачи остались от прежнего процесса. */
    async interruptActive() {
      const rows = await sql`update baleen.jobs set status = 'interrupted', finished_at = now(), error = 'interrupted by a service restart'
        where status in ('queued', 'running') returning ${JOB_SELECT}`;
      await sql`update baleen.job_steps set status = 'failed', finished_at = now() where status = 'running' and job_id = any(${rows.map((r) => r.id)}::bigint[])`;
      return withSteps(rows);
    },
    /** Удаляет удачные дочитки таймера старше days дней: их десятки в сутки, а смотреть нужно ошибки и долгие расчёты. */
    async prune(days = 14) {
      const r = await sql`delete from baleen.jobs where source = 'timer' and status = 'done' and created_at < now() - make_interval(days => ${days}) returning id`;
      return r.length;
    },
  };
}

/**
 * Ход одной задачи. Этапы объявляются заранее (plan), по ходу работы отмечается текущий и сколько сделано.
 * Запись не чаще раза в 3 секунды (кроме начала и конца этапа); сбой записи хода не роняет расчёт — это подсказка человеку.
 * cancelled — администратор снял задачу: циклы расчёта проверяют флаг, checkpoint() бросает CancelledError.
 */
export function makeProgress(journal, id, { log = () => {}, every = 3000 } = {}) {
  const steps = new Map();
  let current = null, lastWrite = 0, timer = null;
  const pending = new Map(); // ключ этапа → неотправленные изменения
  const state = { cancelled: false };
  const write = (fn) => Promise.resolve().then(fn).catch((e) => log(JSON.stringify({ job: id, progress_error: String(e.message || e) })));
  function flush() {
    timer = null; lastWrite = Date.now();
    const batch = [...pending.entries()]; pending.clear();
    return Promise.all(batch.map(([key, patch]) => write(() => journal.step(id, key, patch))));
  }
  const totals = new Map(); // последний известный итог этапа: по завершении «сделано» равно ему
  function queue(key, patch, force) {
    if (patch.total != null) totals.set(key, patch.total);
    pending.set(key, { ...pending.get(key), ...patch });
    if (force || Date.now() - lastWrite >= every) { clearTimeout(timer); return flush(); }
    if (!timer) timer = setTimeout(flush, every - (Date.now() - lastWrite));
    return Promise.resolve();
  }
  const api = {
    id,
    get cancelled() { return state.cancelled; },
    cancel() { state.cancelled = true; },
    checkpoint() { if (state.cancelled) throw new CancelledError(); },
    get current() { return current; },
    /** Объявить этапы: [[ключ, подпись, единица]]. Повторное объявление не стирает сделанное. */
    plan(list) {
      for (const [key, label, unit] of list) if (!steps.has(key)) steps.set(key, { label, unit });
      return write(() => journal.plan(id, list));
    },
    start(key, { total = null, note = null, label } = {}) {
      api.checkpoint();
      current = key;
      write(() => journal.update(id, { stage: key }));
      return queue(key, { status: "running", started_at: now(), total, note, done: total == null ? null : 0, ...(label ? { label } : {}) }, true);
    },
    set(key, patch) { return queue(key, patch, false); },
    done(key, note) {
      if (current === key) current = null;
      const total = totals.get(key);
      return queue(key, { status: "done", finished_at: now(), ...(total != null ? { done: total } : {}), ...(note !== undefined ? { note } : {}) }, true);
    },
    skip(key, note = null) { return queue(key, { status: "skipped", note }, true); },
    fail(key, note) { return queue(key, { status: "failed", finished_at: now(), note }, true); },
    async close() { clearTimeout(timer); await flush(); },
  };
  return api;
}

/** Ход для запуска без журнала (из консоли, тесты расчёта): те же методы, ничего не пишут. */
export function nullProgress() {
  return { id: null, cancelled: false, cancel() {}, checkpoint() {}, current: null, plan() {}, start() {}, set() {}, done() {}, skip() {}, fail() {}, async close() {} };
}

/**
 * Расчёты токенов: один одновременный на токен, каждый — задача в журнале.
 * run(key, { progress, job }) — сам расчёт; kindOf(key) → 'build' | 'refresh'.
 * start(key, { source, by, resumedFrom, attempt }) → обещание результата.
 */
export function makeJobs(run, { journal = makeMemoryJournal(), kindOf = () => "refresh", addressOf = () => null, log = () => {}, beat = 10_000 } = {}) {
  const jobs = new Map(); // ключ токена → { id, startedAt, okAt, error, promise, progress }
  function start(key, { source = "admin", by = null, resumedFrom = null, attempt = 1 } = {}) {
    const cur = jobs.get(key);
    if (cur?.promise) return cur.promise;
    const job = { id: null, startedAt: Date.now(), okAt: cur?.okAt ?? null, error: null, promise: null, progress: null };
    jobs.set(key, job);
    job.promise = (async () => {
      const kind = await kindOf(key);
      job.id = await journal.create({ kind, token_key: key, address: addressOf(key), source, requested_by: by, resumed_from: resumedFrom, attempt })
        .catch((e) => { log(JSON.stringify({ journal_error: String(e.message || e) })); return null; });
      const progress = job.progress = job.id ? makeProgress(journal, job.id, { log }) : nullProgress();
      const hb = job.id ? setInterval(async () => {
        try {
          await journal.update(job.id, { heartbeat_at: now() });
          if (await journal.cancelRequested(job.id)) progress.cancel();
        } catch { /* пульс — подсказка */ }
      }, beat) : null;
      hb?.unref?.();
      try {
        const res = await run(key, { progress, job });
        await progress.close();
        if (job.id) await journal.update(job.id, { status: "done", finished_at: now(), result: res ?? null, stage: null }).catch(() => {});
        job.okAt = Date.now();
        return res;
      } catch (e) {
        const msg = String(e.message || e);
        if (progress.current) progress.fail(progress.current, msg.slice(0, 300));
        await progress.close();
        if (job.id) await journal.update(job.id, { status: e.cancelled ? "cancelled" : "failed", finished_at: now(), error: msg }).catch(() => {});
        job.error = msg;
        throw e;
      } finally {
        clearInterval(hb);
        job.promise = null;
      }
    })();
    return job.promise;
  }
  const state = (key) => { const j = jobs.get(key); return j ? { running: !!j.promise, startedAt: j.startedAt, okAt: j.okAt, error: j.error, id: j.id } : null; };
  /** Снять: идущая задача остановится на ближайшей отметке хода. */
  async function cancel(id) {
    const ok = await journal.requestCancel(id);
    for (const j of jobs.values()) if (j.id === +id && j.progress) j.progress.cancel();
    return ok;
  }
  /**
   * При старте сервиса: задачи прежнего процесса — прерванные; расчёты токенов, которые ещё есть в списке,
   * ставятся заново (не больше трёх попыток подряд, чтобы падающий расчёт не крутился вечно).
   */
  async function recover({ exists = () => true, resumeDiscover = null, resumeDev = null } = {}) {
    const stale = await journal.interruptActive();
    await journal.prune?.().catch(() => 0);
    const resumed = [];
    for (const j of stale) {
      if (j.attempt >= 3) continue;
      if (j.kind === "discover") { if (resumeDiscover && j.address) { resumeDiscover(j); resumed.push(j.id); } continue; }
      /* анализ создателя — не расчёт токена: заново его ставит только свой исполнитель */
      if (j.kind === "dev") { if (resumeDev && j.token_key && exists(j.token_key)) { resumeDev(j); resumed.push(j.id); } continue; }
      if (!j.token_key || !exists(j.token_key) || j.source === "timer") continue; // дочитку таймер поставит сам через 10 минут
      start(j.token_key, { source: "resume", resumedFrom: j.id, attempt: j.attempt + 1 }).catch(() => {});
      resumed.push(j.id);
    }
    return { interrupted: stale.length, resumed };
  }
  /** Снять идущий расчёт токена и дождаться, пока он остановится (до waitMs). true — токен больше не считается. */
  async function stop(key, waitMs = 60_000) {
    const cur = jobs.get(key);
    if (!cur?.promise) return true;
    if (cur.id) await cancel(cur.id).catch(() => {});
    else cur.progress?.cancel();
    const done = cur.promise.then(() => true, () => true);
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(false), waitMs); timer.unref?.(); });
    try { return await Promise.race([done, late]); } finally { clearTimeout(timer); }
  }
  return { start, state, cancel, stop, recover, journal };
}
