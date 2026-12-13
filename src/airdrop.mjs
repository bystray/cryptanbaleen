// Аирдроп это или нет — по транзакции, которой токен впервые пришёл на кошелёк. Купленное приходит через обмен,
// раздача — переводом сразу многим, и подписывает её не получатель.
import { rpc, receipts, solanaOldest } from "./first-seen.mjs";

const SWAP = ["0xd78ad95f", "0xc42079f9", "0x40e9cecb"]; // начало topic0 события Swap: Uniswap v2, v3, v4
const TRANSFER = "0xddf252ad"; // начало topic0 события Transfer
const MANY = 4; // получателей в одной транзакции: столько — уже рассылка; одному шлют и себе на другой кошелёк
const ZERO = "0x" + "0".repeat(40);
const AT_ONCE = 5; // транзакций спрашиваем разом: у кошелька бывают тысячи раздач

/** Обычный кошелёк, а не контракт: без кода или с делегированием EIP-7702. */
const isWallet = (code) => code === "0x" || code.startsWith("0xef0100");

/**
 * EVM → Map токен → true (аирдроп) / false. Аирдроп: в транзакции нет обмена, получателей много, прислал обычный кошелёк,
 * подписали не свои.
 * own — кошельки того же человека. Чей ответ не получен, в Map не попадает и проверяется в следующий раз.
 * opts.step(часть Map, сколько токенов прошли) — после каждой порции: чтобы ход был виден и отметки сохранялись по пути.
 */
export async function evmDrops(wallet, chain, tokens, own, opts) {
  const first = await receipts(wallet, chain, opts), codes = new Map(), out = new Map();
  const ask = async (token) => {
    const r = first.get(token);
    if (!r?.hash || !r.from || r.from === ZERO) return void out.set(token, false); // прихода не видно или это выпуск
    try {
      const tx = await rpc(chain, "eth_getTransactionReceipt", [r.hash], opts);
      const to = new Set(tx.logs.filter((l) => l.address.toLowerCase() === token && l.topics[0]?.startsWith(TRANSFER)).map((l) => l.topics[2]));
      if (to.size < MANY || own.includes(tx.from.toLowerCase()) || tx.logs.some((l) => SWAP.includes(l.topics[0]?.slice(0, 10)))) return void out.set(token, false);
      if (!codes.has(r.from)) codes.set(r.from, await rpc(chain, "eth_getCode", [r.from, "latest"], opts));
      out.set(token, isWallet(codes.get(r.from)));
    } catch { /* в следующий раз */ }
  };
  for (let i = 0; i < tokens.length; i += AT_ONCE) {
    const part = tokens.slice(i, i + AT_ONCE);
    await Promise.all(part.map(ask));
    await opts.step?.(new Map(part.filter((t) => out.has(t)).map((t) => [t, out.get(t)])), part.length);
  }
  return out;
}

/**
 * Solana → true / false; null — спросить ещё раз. Правило осторожнее: перевод одному получателю бывает и покупкой
 * (кривая, бот), поэтому аирдроп — это когда не подписывали, другие токены не двигались и получателей много.
 */
export async function solanaDrop(wallet, mint, own, opts) {
  const oldest = await solanaOldest(wallet, mint, opts);
  if (!oldest) return false; // история длиннее предела: это не свежая раздача
  const tx = await rpc("solana", "getTransaction", [oldest.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }], opts);
  if (!tx?.meta) return null;
  if (tx.transaction.message.accountKeys.some((k) => k.signer && own.includes(k.pubkey))) return false;
  const amounts = (list) => new Map((list ?? []).map((b) => [b.accountIndex, { mint: b.mint, amount: Number(b.uiTokenAmount.uiAmountString) }]));
  const pre = amounts(tx.meta.preTokenBalances), post = amounts(tx.meta.postTokenBalances);
  let got = 0;
  for (const i of new Set([...pre.keys(), ...post.keys()])) {
    const change = (post.get(i)?.amount ?? 0) - (pre.get(i)?.amount ?? 0);
    if (!change) continue;
    if ((post.get(i) ?? pre.get(i)).mint !== mint) return false; // двигался другой токен — это обмен
    if (change > 0) got++;
  }
  return got >= MANY;
}
