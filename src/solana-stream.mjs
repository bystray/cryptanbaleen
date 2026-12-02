// Потоковый расчёт позиций всех держателей SPL-токена: транзакции по порядку, LIFO в памяти (общее правило applyTx).
//  - нетто токена по владельцу берётся из балансов транзакции до и после;
//  - площадка (пул, кривая): владелец-программа (адрес вне кривой ed25519), не подписывающий транзакции, у которого
//    токен и другие токены не раз двигались навстречу друг другу;
//  - у кривой запуска pump.fun встречная сторона — нативный SOL на самом адресе кривой (не токен): он тоже считается встречным;
//  - цена сделки = долларовая стоимость встречных токенов площадки / токены площадки;
//  - отправитель-программа цену входа не передаёт (то же правило, что для контрактов на Robinhood).
import { applyTx } from "./stream.mjs";

export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WSOL = "So11111111111111111111111111111111111111112";
const EPS = 0.001;
const MIN_VENUE_SWAPS = 3;
const MIN_NATIVE_SWAPS = 50;
// сделки мельче этой суммы дают цену, искажённую округлением: в свечи и «цену сейчас» не идут (в позиции идут)
const MIN_CANDLE_USD = 1;

/* ── лежит ли адрес на кривой ed25519: обычный кошелёк лежит, адрес программы (PDA) нет ── */
const ABC = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const P = 2n ** 255n - 19n;
const mod = (a) => ((a % P) + P) % P;
const pow = (b, e) => { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; };
const D = mod(-121665n * pow(121666n, P - 2n));
export function onCurve(address) {
  let n = 0n;
  for (const ch of address) { const i = ABC.indexOf(ch); if (i < 0) return false; n = n * 58n + BigInt(i); }
  const bytes = [];
  while (n > 0n) { bytes.push(Number(n & 255n)); n >>= 8n; }
  for (const ch of address) { if (ch !== "1") break; bytes.push(0); }
  if (bytes.length > 32) return false;
  while (bytes.length < 32) bytes.push(0);
  bytes.reverse(); // байты адреса в исходном порядке
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 127 : bytes[i]);
  if (y >= P) return false;
  const u = mod(y * y - 1n), v = mod(D * y * y + 1n);
  const x2 = mod(u * pow(v, P - 2n));
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}

const netOf = (rec, mint) => { const m = new Map(); for (const [o, mt, v] of rec.tok) if (mt === mint) m.set(o, (m.get(o) || 0) + v); return m; };

/** Площадки токена по всей загруженной истории. */
export function findVenues(records, mint, known = []) {
  const swaps = new Map(), nativeSwaps = new Map(), signed = new Set();
  for (const r of records) {
    for (const a of r.signers) signed.add(a);
    for (const [owner, dv] of netOf(r, mint)) {
      if (Math.abs(dv) <= EPS) continue;
      if (r.tok.some(([o, mt, v]) => o === owner && mt !== mint && Math.sign(v) === -Math.sign(dv))) swaps.set(owner, (swaps.get(owner) || 0) + 1);
      else if (r.sol?.some(([k, v]) => k === owner && Math.sign(v) === -Math.sign(dv))) nativeSwaps.set(owner, (nativeSwaps.get(owner) || 0) + 1);
    }
  }
  const venues = new Set(known);
  for (const [owner, n] of swaps) if (n >= MIN_VENUE_SWAPS && !signed.has(owner) && !onCurve(owner)) venues.add(owner);
  // кривая запуска: на ней сотни сделок; адрес-программа с горстью таких сделок (бот, хранилище) площадкой не считается
  for (const [owner, n] of nativeSwaps) if (n >= MIN_NATIVE_SWAPS && !signed.has(owner) && !onCurve(owner)) venues.add(owner);
  return { venues, swaps };
}

/** Сделка транзакции: сторона и цена в долларах по встречным токенам площадок. usdOf(mint, ms) — курс токена или null. */
export function dealOf(rec, mint, venues, usdOf, ms) {
  let tok = 0, usd = 0, unknown = false;
  for (const venue of venues) {
    let dv = 0;
    for (const [o, mt, v] of rec.tok) if (o === venue && mt === mint) dv += v;
    if (Math.abs(dv) <= EPS) continue;
    let value = 0, legs = 0, bad = false;
    for (const [o, mt, v] of rec.tok) {
      if (o !== venue || mt === mint || Math.abs(v) < 1e-12) continue;
      const rate = usdOf(mt, ms);
      if (rate == null) { bad = true; continue; }
      value += v * rate; legs++;
    }
    // кривая запуска: встречная сторона — нативный SOL самого адреса кривой
    if (!legs && !bad) for (const [k, v] of rec.sol ?? []) {
      if (k !== venue) continue;
      const rate = usdOf(WSOL, ms);
      if (rate == null) { bad = true; continue; }
      value += v * rate; legs++;
    }
    // встречная стоимость должна идти навстречу токену: иначе это добавление или снятие ликвидности, а не сделка
    if (!legs || Math.sign(value) !== -Math.sign(dv)) { if (bad) unknown = true; continue; }
    tok += dv; usd += value;
  }
  if (Math.abs(tok) <= EPS || Math.sign(usd) !== -Math.sign(tok)) return { deal: null, unknown };
  return { deal: { side: tok < 0 ? "buy" : "sell", px: Math.abs(usd / tok), usd: Math.abs(usd), tok: Math.abs(tok) }, unknown };
}

/** Проигрывает записи по порядку в состоянии st (newState() или восстановленное из хранилища). */
export async function runSolana(st, records, { mint, venues, usdOf, progress = null }) {
  let n = 0;
  const stats = { tx: 0, deals: 0, transfers: 0, unknownQuote: 0, noChange: 0, fromProgram: 0 };
  const isContract = async (a) => !onCurve(a);
  for (const rec of records) {
    if (progress && ++n % 500 === 0) { progress.checkpoint(); progress.set("compute", { done: n }); }
    const ms = rec.t * 1000;
    const nets = netOf(rec, mint);
    for (const v of venues) nets.delete(v);
    for (const [o, n] of nets) if (Math.abs(n) <= 1e-9) nets.delete(o);
    if (!nets.size) { stats.noChange++; continue; }
    const { deal, unknown } = dealOf(rec, mint, venues, usdOf, ms);
    if (unknown) stats.unknownQuote++;
    stats.tx++;
    if (deal) stats.deals++; else stats.transfers++;
    await applyTx(st, { nets, ms, side: deal ? deal.side : null, px: deal ? deal.px : null, src: "solana", isContract, candle: !deal || deal.usd >= MIN_CANDLE_USD, stats });
    st.cursor = rec.slot;
  }
  stats.fromProgram = stats.fromContract || 0;
  return stats;
}
