// Анализ создателя запуска целиком: задача журнала (запускает администратор) и чтение готового результата для вкладки Dev.
// Результат хранится в token_meta под ключом devAudit и меняется только следующим запуском анализа.
import { loadConfig, normAddr } from "./service.mjs";
import { makeClient, CHAINS } from "./resolver.mjs";
import { findDev } from "./launch.mjs";
import { serviceKind } from "./candle.mjs";
import { buildBubbles } from "./bubbles.mjs";
import { nullProgress } from "./jobs.mjs";
import { shareOf, recipientsOf, flagsOf, locksOf, DEV_AUDIT_VERSION } from "./dev-audit.mjs";
import { evmLaunches, evmMoney, PONS, launchedToken, claimedFees } from "./dev-audit-evm.mjs";
import { findSolanaDev, solanaDevAudit } from "./dev-audit-solana.mjs";
import { makeSolana } from "./solana-load.mjs";

const BURN = new Set(["0x0000000000000000000000000000000000000000", "0x000000000000000000000000000000000000dead", "0x00000000000000000000000000000000000dead0", "1nc1nerator11111111111111111111111111111111"]);

export const DEV_STEPS = [
  ["dev", "Finding the creator of the launch"],
  ["share", "Creator's share and wallets it passed tokens to"],
  ["launches", "Other launches of the creator", "launches"],
  ["fees", "Creator fees"],
  ["money", "Creator funds"],
  ["save", "Saving the result"],
];

/** Кластер создателя по переводам токена (те же правила, что у «Пузырей»). */
function devCluster({ rows, links, supply, px, dev, skip }) {
  const { clusters } = buildBubbles({ rows, links, supply, px, skip, pin: new Map([[dev, "dev"]]) });
  const c = clusters.find((x) => x.wallets.some((w) => w.wallet === dev));
  if (!c) return null;
  return { size: c.size, sharePct: c.sharePct, peakPct: c.peakPct, invested: c.invested, pnl: c.pnl, approx: c.approx,
    wallets: c.wallets.slice(0, 30).map((w) => ({ wallet: w.wallet, role: w.role, sharePct: w.sharePct, peakPct: w.peakPct, pnl: w.pnl })), edges: c.edges.slice(0, 60) };
}

/** Задача «анализ dev»: ход пишется в журнал, ошибка одной сетевой части не губит остальные — она попадает в notes. */
export async function runDevAudit(key, { store, progress = nullProgress(), log = () => {} }) {
  const t = loadConfig().tokens[key];
  if (!t) throw new Error("unknown token " + key);
  const cursor = await store.cursor(t.address);
  if (cursor == null) throw new Error("the token is not computed yet");
  const chain = t.chain ?? "robinhood", solana = chain === "solana";
  const notes = [];
  const known = new Map(Object.values(loadConfig().tokens).map((x) => [normAddr(x.address), x.key]));
  progress.plan(DEV_STEPS);

  progress.start("dev");
  const c = solana ? null : makeClient(chain), sol = solana ? makeSolana() : null;
  let dev = solana ? null : await store.getMeta(t.address, "dev");
  if (solana) dev = await findSolanaDev(sol, t.address);
  else if (!dev?.wallet) { dev = await findDev(c, t); await store.setMeta(t.address, "dev", dev); }
  /* Pons: создатель по фабрике (deployer) — верный и при запуске через смарт-аккаунт, где отправитель транзакции — бандлер */
  const pons = solana ? null : PONS[chain] ?? null;
  let launch = null;
  if (pons) {
    try { launch = await launchedToken(c, pons.factory, t.address); } catch (e) { if (e.cancelled) throw e; }
    if (launch && launch.deployer !== normAddr(dev?.wallet ?? "")) {
      if (dev?.wallet) notes.push("the creator is taken from the launch factory (deployer), not from the launch transaction sender " + normAddr(dev.wallet));
      dev = { ...(dev ?? {}), wallet: launch.deployer };
    }
  }
  progress.done("dev", dev?.wallet ?? "not found");
  if (!dev?.wallet) {
    for (const k of ["share", "launches", "fees", "money"]) progress.skip(k, "creator not found");
    progress.start("save");
    const res = { v: DEV_AUDIT_VERSION, at: new Date().toISOString(), chain, dev: null, notes: [dev?.reason ?? "the creator of the launch was not found"] };
    await store.setMeta(t.address, "devAudit", res);
    progress.done("save");
    return { dev: null };
  }
  const wallet = normAddr(dev.wallet);

  progress.start("share");
  const last = await store.getMeta(t.address, "last"), px = last ? last.px : null;
  const rows = await store.loadPositions(t.address), links = await store.loadLinks(t.address);
  const byWallet = new Map(rows.map((r) => [r.wallet, r]));
  const skip = (w) => BURN.has(w) || !!serviceKind(w, t.launchHook) || t.skip?.has?.(w);
  const share = shareOf({ dev: wallet, rows, links, supply: t.supply, px, burnAddrs: BURN, relayWindowRows: byWallet });
  /* переводы dev контрактам (блокировка, вестинг): не кошельки-получатели, а отдельные строки доли */
  const contracts = new Set();
  if (!solana) {
    for (const o of [...share.out].sort((a, b) => b.tokens - a.tokens).slice(0, 12)) {
      if (skip(o.wallet)) continue;
      try { const code = await c.call("eth_getCode", [o.wallet, "latest"], 4); if (code && code !== "0x") contracts.add(o.wallet); } catch (e) { if (e.cancelled) throw e; }
    }
  }
  share.locks = locksOf({ dev: wallet, links, rows, contracts, supply: t.supply });
  share.sentPct = Math.max(0, share.sentPct - share.locks.lockedPct);
  const recipients = recipientsOf({ out: share.out, rows, links, supply: t.supply, px, skip: (w) => skip(w) || contracts.has(w) });
  delete share.out;
  const cluster = devCluster({ rows, links, supply: t.supply, px, dev: wallet, skip });
  progress.done("share", `${recipients.count} recipients`);

  let launches = null, money = null, fees = null;
  let quoteUsd = null;
  try { quoteUsd = Number(await store.getMeta(t.address, "ethusd")) || null; } catch { /* без курса — суммы только в монете сети */ }
  /* получатель комиссий, если это не создатель, — связанный кошелёк: его запуски и выводы считаются вместе */
  const linked = launch && launch.feeRecipient !== wallet && launch.feeRecipient !== "0x" + "0".repeat(40) ? [{ wallet: launch.feeRecipient, why: "receives the creator fees of this token" }] : [];
  if (solana) {
    progress.start("launches");
    try {
      const r = await solanaDevAudit({ mint: t.address, dev: wallet, tokens: known, progress, log, sol });
      launches = r.launches; money = r.money;
      progress.done("launches", launches.available ? `${launches.list.length} launches` : "unavailable");
      progress.skip("fees", "EVM launchpads only");
      progress.start("money"); progress.done("money", money.available ? null : "unavailable");
    } catch (e) {
      if (e.cancelled) throw e;
      notes.push("launches and funds: " + String(e.message || e).slice(0, 200));
      progress.fail("launches", String(e.message || e).slice(0, 200)); progress.skip("fees", "failed with launches"); progress.skip("money", "failed with launches");
    }
  } else {
    const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;
    let isCreator = async () => false;
    progress.start("launches");
    try {
      const r = await evmLaunches(c, { chain, token: t.address, dev: wallet, launchTx: dev.tx, head, tokens: known, progress,
        manager: t.manager, launchHook: t.launchHook, quoteUsd, also: linked.map((x) => x.wallet) });
      isCreator = async (w) => w !== wallet && await r.isCreator(w);
      launches = r.available ? { available: true, list: r.list, platform: r.platform, pons: r.pons, linked } : { available: false, reason: r.reason };
      progress.done("launches", r.available ? `${r.list.length} by this creator` : r.reason);
    } catch (e) {
      if (e.cancelled) throw e;
      notes.push("launches: " + String(e.message || e).slice(0, 200));
      launches = { available: false, reason: "failed: " + String(e.message || e).slice(0, 200) };
      progress.fail("launches", String(e.message || e).slice(0, 200));
    }
    progress.start("fees");
    if (!pons || !launch) progress.skip("fees", "not a Pons launch");
    else {
      try {
        const wallets = [];
        for (const [w, role] of [[wallet, "creator"], ...linked.map((x) => [x.wallet, "fee recipient"])]) {
          const f = await claimedFees(c, pons.escrow, w, head, { progress });
          wallets.push({ wallet: w, role, total: f.total, claims: f.claims.slice(-60) });
        }
        const total = wallets.reduce((s, x) => s + x.total, 0);
        fees = { available: true, quote: CHAINS[chain].quote, total, usd: quoteUsd > 0 ? total * quoteUsd : null, feeRecipient: launch.feeRecipient, wallets };
        progress.done("fees", total.toFixed(4) + " " + CHAINS[chain].quote);
      } catch (e) {
        if (e.cancelled) throw e;
        notes.push("fees: " + String(e.message || e).slice(0, 200));
        fees = { available: false, reason: "failed: " + String(e.message || e).slice(0, 200) };
        progress.fail("fees", String(e.message || e).slice(0, 200));
      }
    }
    progress.start("money");
    try {
      money = await evmMoney(c, { chain, dev: wallet, head, isCreator, progress });
      progress.done("money", money.available ? `${money.txs} outgoing transactions` : "no data source");
    } catch (e) {
      if (e.cancelled) throw e;
      notes.push("funds: " + String(e.message || e).slice(0, 200));
      money = { available: false, reason: "failed: " + String(e.message || e).slice(0, 200) };
      progress.fail("money", String(e.message || e).slice(0, 200));
    }
  }

  progress.start("save");
  const flags = flagsOf({ share, recipients, launches: launches?.available ? launches : null, money: money?.available ? money : null, fees: fees?.available ? fees : null });
  /* что проверено: без истории переводов ETH связанные кошельки ищутся только через фабрику (получатель комиссий) */
  const scope = money?.available ? "funds" : linked.length ? "fee-recipient" : "creator";
  const res = { v: DEV_AUDIT_VERSION, at: new Date().toISOString(), chain, quote: solana ? "SOL" : CHAINS[chain].quote,
    dev: { wallet, tx: dev.tx ?? null, block: dev.block ?? null, at: dev.at ?? null, boughtPct: dev.boughtPct ?? null },
    share, recipients, cluster, launches, fees, money, flags, scope, notes };
  await store.setMeta(t.address, "devAudit", res);
  progress.done("save");
  log(JSON.stringify({ dev_audit: key, dev: wallet, recipients: recipients.count, launches: launches?.list?.length ?? null, fees: fees?.total ?? null, caution: flags.caution }));
  return { dev: wallet, recipients: recipients.count, launches: launches?.list?.length ?? null, caution: flags.caution };
}

/** Вкладка Dev: только сохранённый результат, без обращений к сети. */
export async function devView(key, store) {
  const t = loadConfig().tokens[key];
  if (!t) return null;
  const built = (await store.cursor(t.address)) != null;
  const audit = built ? await store.getMeta(t.address, "devAudit") : null;
  return { key, symbol: t.symbol, name: t.name, address: t.address, chain: t.chain ?? "robinhood", supply: t.supply, built,
    audit: audit && audit.v === DEV_AUDIT_VERSION ? audit : null };
}
