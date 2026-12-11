// Комиссия пула токена Solana — только для значка на странице. Цены позиций берутся из того, сколько реально пришло в пул
// и ушло из него, и комиссия, которая остаётся в пуле, в них уже есть: цены этим не меняются.
// Ставка читается из настроек самого крупного пула (по DexScreener): Raydium и Meteora DAMM v2. Остальные площадки — без значка
// (у pump.fun комиссия уходит мимо пула, и в ценах её нет).

const DAY = 86_400_000, HOUR = 3_600_000;

const getJson = async (url, fetcher) => {
  const r = await fetcher(url, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${new URL(url).host}`);
  return r.json();
};

/** Самый крупный по ликвидности пул токена из ответа DexScreener или null. */
export function mainPool(pairs, mint) {
  const own = (pairs ?? []).filter((p) => p.chainId === "solana" && (p.baseToken?.address === mint || p.quoteToken?.address === mint));
  own.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0) || (b.volume?.h24 ?? 0) - (a.volume?.h24 ?? 0));
  return own[0] ?? null;
}

const valid = (x) => (x > 0 && x < 0.5 ? +x.toFixed(6) : 0);

/** { rate, pool } главного пула; rate 0 — ставку этой площадки не читаем. Сбой сети — исключение. */
export async function readPoolFee(mint, fetcher = fetch) {
  const p = mainPool((await getJson("https://api.dexscreener.com/latest/dex/tokens/" + mint, fetcher)).pairs, mint);
  if (!p) return { rate: 0, pool: null };
  const pool = p.pairAddress;
  if (p.dexId === "raydium") {
    const d = (await getJson("https://api-v3.raydium.io/pools/info/ids?ids=" + pool, fetcher)).data?.[0];
    return { rate: valid(d?.feeRate), pool };
  }
  if (p.dexId === "meteora" && p.labels?.includes("DYN2")) {
    const c = (await getJson("https://damm-v2.datapi.meteora.ag/pools/" + pool, fetcher)).pool_config;
    /* пока ставка меняется по расписанию, одного числа нет */
    return { rate: c?.is_fee_scheduler_active ? 0 : valid(c?.base_fee_pct / 100), pool };
  }
  return { rate: 0, pool };
}

/**
 * Обновляет сохранённую ставку (meta fee): при первом расчёте, при новой площадке (токен переехал в пул) и раз в сутки.
 * Сбой не мешает расчёту: остаётся прежняя ставка, повтор не раньше чем через час.
 */
export async function refreshPoolFee(t, store, { newVenue = false, log = () => {}, read = readPoolFee, now = Date.now() } = {}) {
  const saved = await store.getMeta(t.address, "fee");
  if (!newVenue && saved && now - saved.at < DAY) return;
  const tried = await store.getMeta(t.address, "feeTry");
  if (!newVenue && tried && now - tried < HOUR) return;
  try {
    const fee = await read(t.address);
    await store.setMeta(t.address, "fee", { ...fee, at: now });
    log(JSON.stringify({ fee: t.key, ...fee }));
  } catch (e) {
    log("fee: " + (e.message || e));
    await store.setMeta(t.address, "feeTry", now);
  }
}
