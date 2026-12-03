// Проверка подписи personal_sign (EIP-191) без зависимостей: keccak-256 и восстановление адреса на secp256k1.
// В node:crypto нет ни keccak (sha3-256 — другая набивка), ни ecrecover, поэтому оба написаны здесь на BigInt.

const M64 = (1n << 64n) - 1n;
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const rotl = (x, n) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);

function keccakF(s) {
  for (let round = 0; round < 24; round++) {
    const c = new Array(5);
    for (let x = 0; x < 5; x++) c[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) s[y + x] ^= d;
    }
    const b = new Array(25);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 25; y += 5) s[y + x] = b[y + x] ^ (~b[y + ((x + 1) % 5)] & M64 & b[y + ((x + 2) % 5)]);
    s[0] ^= RC[round];
  }
}

/** keccak-256 (как в Ethereum, набивка 0x01, а не 0x06 у SHA3). */
export function keccak256(data) {
  const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  const rate = 136;
  const padded = Buffer.alloc(Math.ceil((bytes.length + 1) / rate) * rate);
  bytes.copy(padded);
  padded[bytes.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) s[i] ^= padded.readBigUInt64LE(off + i * 8);
    keccakF(s);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], i * 8);
  return out;
}

// secp256k1
const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
export const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
export const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m = P) => ((a % m) + m) % m;
function inv(a, m = P) {
  let [lo, hi, x0, x1] = [mod(a, m), m, 1n, 0n];
  while (lo > 1n) { const q = hi / lo; [lo, hi] = [hi - q * lo, lo]; [x0, x1] = [x1 - q * x0, x0]; }
  return mod(x0, m);
}
function powmod(b, e, m = P) {
  let r = 1n;
  b = mod(b, m);
  for (; e > 0n; e >>= 1n, b = (b * b) % m) if (e & 1n) r = (r * b) % m;
  return r;
}

// Точки в якобиевых координатах [X, Y, Z]; null — бесконечность.
function jDouble(p) {
  if (!p || p[1] === 0n) return null;
  const [x, y, z] = p;
  const yy = (y * y) % P, s = (4n * x * yy) % P, m = (3n * x * x) % P;
  const x3 = mod(m * m - 2n * s), y3 = mod(m * (s - x3) - 8n * yy * yy), z3 = (2n * y * z) % P;
  return [x3, y3, z3];
}
function jAdd(p, q) {
  if (!p) return q;
  if (!q) return p;
  const [x1, y1, z1] = p, [x2, y2, z2] = q;
  const z1z1 = (z1 * z1) % P, z2z2 = (z2 * z2) % P;
  const u1 = (x1 * z2z2) % P, u2 = (x2 * z1z1) % P, s1 = (y1 * z2 * z2z2) % P, s2 = (y2 * z1 * z1z1) % P;
  if (u1 === u2) return s1 === s2 ? jDouble(p) : null;
  const h = mod(u2 - u1), r = mod(s2 - s1), hh = (h * h) % P, hhh = (h * hh) % P, v = (u1 * hh) % P;
  const x3 = mod(r * r - hhh - 2n * v), y3 = mod(r * (v - x3) - s1 * hhh), z3 = (z1 * z2 * h) % P;
  return [x3, y3, z3];
}
function jMul(pt, k) {
  let r = null, a = [pt[0], pt[1], 1n];
  for (; k > 0n; k >>= 1n, a = jDouble(a)) if (k & 1n) r = jAdd(r, a);
  return r;
}
function affine(p) {
  if (!p) return null;
  const zi = inv(p[2]), zi2 = (zi * zi) % P;
  return [(p[0] * zi2) % P, (p[1] * zi2 * zi) % P];
}
export const mul = (pt, k) => affine(jMul(pt, mod(k, N)));

const toBig = (buf) => BigInt("0x" + (Buffer.from(buf).toString("hex") || "0"));
const hex32 = (n) => n.toString(16).padStart(64, "0");

/** Адрес из открытого ключа (точки): последние 20 байт keccak от X‖Y. */
export const addressOf = (pt) => "0x" + keccak256(Buffer.from(hex32(pt[0]) + hex32(pt[1]), "hex")).subarray(12).toString("hex");

/** Хеш сообщения personal_sign: "\x19Ethereum Signed Message:\n" + длина в байтах + сообщение. */
export function personalHash(message) {
  const m = Buffer.from(message, "utf8");
  return keccak256(Buffer.concat([Buffer.from("\x19Ethereum Signed Message:\n" + m.length, "utf8"), m]));
}

/** Восстановить адрес подписавшего из хеша и подписи 65 байт (r‖s‖v, v = 27/28 или 0/1). Ошибка, если подпись негодна. */
export function recoverAddress(hash, signature) {
  const sig = Buffer.from(String(signature).replace(/^0x/, ""), "hex");
  if (sig.length !== 65) throw new Error("signature must be 65 bytes");
  const r = toBig(sig.subarray(0, 32)), s = toBig(sig.subarray(32, 64));
  let v = sig[64];
  if (v >= 27) v -= 27;
  if (v !== 0 && v !== 1) throw new Error("invalid signature v");
  if (r <= 0n || r >= N || s <= 0n || s >= N) throw new Error("r or s out of range");
  const x = r;
  const alpha = mod(x * x * x + 7n);
  let y = powmod(alpha, (P + 1n) / 4n);
  if ((y * y) % P !== alpha) throw new Error("r is not a curve point");
  if ((y & 1n) !== BigInt(v)) y = P - y;
  const e = mod(toBig(hash), N), ri = inv(r, N);
  // Q = r⁻¹ (sR − eG)
  const q = affine(jAdd(jMul([x, y], mod(s * ri, N)), jMul(G, mod(-e * ri, N))));
  if (!q) throw new Error("key not recovered");
  return addressOf(q);
}

/** Адрес, подписавший сообщение personal_sign, в нижнем регистре. */
export const recoverPersonal = (message, signature) => recoverAddress(personalHash(message), signature);

/** Подпись для тестов: (hash, приватный ключ BigInt) → 0x r‖s‖v, low-s как у кошельков. */
export function signHash(hash, d, k) {
  const e = mod(toBig(hash), N);
  for (;;) {
    const R = mul(G, k);
    const r = mod(R[0], N);
    let s = mod(inv(k, N) * (e + r * d), N), v = Number(R[1] & 1n);
    if (r === 0n || s === 0n) { k = mod(k + 1n, N); continue; }
    if (s > N / 2n) { s = N - s; v ^= 1; }
    return "0x" + hex32(r) + hex32(s) + (27 + v).toString(16);
  }
}
