/**
 * Реестр фигур «Залива»: какие бывают виды, по каким правилам кошелёк становится кошельком-китом, акулой или медузой, и какие у фигур
 * движения с настраиваемыми параметрами. Модуль общий: его читает браузер (bay-fig.js, bay-app.js), сервер (хранение и проверка правок
 * движений) и тесты. Здесь только данные и чистые функции, ни DOM, ни сети.
 *
 * Три слоя:
 *   1. Классификация — SPECIES, classify(), mechKind(): происхождение (органическая, механическая, неизвестная) и вид по размеру.
 *   2. Движения — MOTIONS: что можно настраивать у каждого движения (ограничения, значения по умолчанию).
 *   3. Сборка — motionParts(значения): кусочки CSS движений. При значениях по умолчанию они совпадают с тем, что раньше было вписано в bay-fig.js.
 */

/* ── 1. Классификация ──────────────────────────────────────────────────────────────────────────────────────────── */

/** Порог кита (и «бывшего кита»-дельфина), % эмиссии; он же порог акулы у механических. */
export const WHALE_PCT = 1;
/** Порог барракуды у механических, % эмиссии; ниже — дрон. */
export const BARRACUDA_PCT = 0.3;
/** Ниже этой доли эмиссии (%) кошелёк в заливе не рисуется, а идёт в сводку «скрытых» (на сервере: FISH_MIN в src/changes.mjs). */
export const FISH_MIN_PCT = 0.05;
/** Направление по сделкам за период — те же числа, что в bay-app.js (whaleDir / fishDir); совпадение сторожит test/figures-registry.test.mjs. */
export const WHALE_DIR_MIN = 0.6, WHALE_PITCH = [30, 65], FISH_PITCH_MAX = 25, DOLPHIN_LEAP_MIN = 0.6;

/**
 * Виды. origin: organic (есть цена входа), mechanical (токены получены без покупки в пуле — цены входа нет), unknown (источник не разобран).
 * rule — правило словами, для страницы атласа; сама логика в classify().
 */
export const SPECIES = {
  whale: { origin: "organic", name: "Whale", rule: `Has an entry price and holds at least ${WHALE_PCT} % of supply now` },
  dolphin: { origin: "organic", name: "Dolphin", rule: `Has an entry price; peak was at least ${WHALE_PCT} %, now below it (a former whale)` },
  fish: { origin: "organic", name: "Fish", rule: `Has an entry price; never reached ${WHALE_PCT} %` },
  "mech-shark": { origin: "mechanical", name: "Shark", rule: `No entry price; size at least ${WHALE_PCT} % (by peak, if it has already sold everything)` },
  "mech-barracuda": { origin: "mechanical", name: "Barracuda", rule: `No entry price; size from ${BARRACUDA_PCT} % to ${WHALE_PCT} %` },
  "mech-drone": { origin: "mechanical", name: "Drone", rule: `No entry price; size below ${BARRACUDA_PCT} %` },
  "mech-jelly": { origin: "unknown", name: "Jellyfish", rule: "The source of the tokens is not resolved" },
};
export const ORIGINS = ["organic", "mechanical", "unknown"];

/** Вид механической фигуры по размеру, % эмиссии: shark / barracuda / drone. */
export const mechKind = (pct) => (pct >= WHALE_PCT ? "shark" : pct >= BARRACUDA_PCT ? "barracuda" : "drone");

/**
 * Рисуется ли кошелёк в заливе (иначе он только в сводке «скрытых»). Рисуются: доля не меньше FISH_MIN_PCT; а у механического, что уже вышел
 * (остатка нет), — только если пик был не меньше WHALE_PCT и покупок в пуле не было. Свои кошельки пользователя рисуются всегда (здесь не учтено).
 */
export function isShown({ hasEntry = false, pct = 0, peakPct = 0, exited = false } = {}) {
  if (!hasEntry && exited) return peakPct >= WHALE_PCT;
  return pct >= FISH_MIN_PCT;
}

/** Кит: по сделкам за период (buys, sells) → { fountain, pitch } или null. Много покупок — фонтан, много продаж — нос вниз тем сильнее, чем больше доля продаж. */
export function whaleDir({ buys = 0, sells = 0 } = {}) {
  const n = buys + sells; if (!n) return null;
  if (buys / n >= WHALE_DIR_MIN) return { fountain: true, pitch: 0 };
  if (sells / n >= WHALE_DIR_MIN) { const t = (sells / n - WHALE_DIR_MIN) / (1 - WHALE_DIR_MIN); return { fountain: false, pitch: WHALE_PITCH[0] + (WHALE_PITCH[1] - WHALE_PITCH[0]) * t }; }
  return null;
}
/** Рыба и дельфин: наклон пропорционален перевесу сделок (покупки — нос вверх, продажи — вниз); дельфин, что в основном покупал, ещё и прыгает. */
export function fishDir({ buys = 0, sells = 0 } = {}, dolphin = false) {
  const n = buys + sells; if (!n) return null;
  const pitch = FISH_PITCH_MAX * (sells - buys) / n;
  return Math.abs(pitch) < 1 ? null : { fountain: false, pitch, leap: !!dolphin && buys / n >= DOLPHIN_LEAP_MIN };
}

/**
 * Вид и причина по данным кошелька в токене.
 *   hasEntry  есть цена входа; unknown — источник токенов не разобран (тогда hasEntry не важен)
 *   pct       доля эмиссии сейчас, %; peakPct — пик доли; exited — механическая фигура уже вышла (размер берётся по пику)
 * → { origin, species, size, rule }: size — доля, по которой считается размер фигуры.
 */
export function classify({ hasEntry = false, unknown = false, pct = 0, peakPct = 0, exited = false } = {}) {
  if (unknown) return { origin: "unknown", species: "mech-jelly", size: pct, rule: SPECIES["mech-jelly"].rule };
  if (!hasEntry) {
    const size = exited ? peakPct : pct, species = "mech-" + mechKind(size);
    return { origin: "mechanical", species, size, rule: SPECIES[species].rule };
  }
  const species = pct >= WHALE_PCT ? "whale" : peakPct >= WHALE_PCT ? "dolphin" : "fish";
  return { origin: "organic", species, size: pct, rule: SPECIES[species].rule };
}

/* ── 2. Движения: что настраивается ────────────────────────────────────────────────────────────────────────────── */

const SPEED = { label: "Speed ×", unit: "×", min: 0.25, max: 4, step: 0.05, def: 1 };
const angle = (label, def, max = 45) => ({ label, unit: "°", min: 0, max, step: 0.1, def });
const factor = (label, max = 3) => ({ label, unit: "×", min: 0, max, step: 0.05, def: 1 });

/**
 * Настраиваемые движения. params: key → { label, unit, min, max, step, def }. Значения по умолчанию — те, что были вписаны в CSS фигур.
 * Скорость — множитель: период движения делится на неё (2 — вдвое быстрее). Размах и углы — как в названии.
 * Сама привязка движения к фигуре (кому какое) остаётся в bay-fig.js: движение здесь описывает только «как».
 */
export const MOTIONS = {
  bob: { name: "Bobbing", who: "Whale, shark, jellyfish; also the underlay of every fish", params: { amp: factor("Amplitude ×"), speed: SPEED } },
  wave: { name: "Body wave", who: "Whale: the body strips swing in a wave", params: { amp: factor("Amplitude ×"), speed: SPEED } },
  flip: { name: "Fin flip", who: "Whale: pectoral fins", params: { angle: angle("Angle", 8), speed: SPEED } },
  tail: { name: "Tail beat", who: "Fish, dolphin, barracuda, drone: the tail segment", params: { angle: angle("Angle", 13), speed: SPEED } },
  body: { name: "Body sway", who: "Fish, dolphin, barracuda, drone: the middle segment", params: { angle: angle("Angle", 4), speed: SPEED } },
  dart: { name: "Dart", who: "Fish, dolphin, barracuda, drone: a quick lunge forward", params: { dist: { label: "Distance ×", unit: "×", min: 0, max: 6, step: 0.1, def: 2 }, speed: SPEED } },
  leap: { name: "Leap", who: "Dolphin that mostly buys: an arc above the water", params: { up: angle("Nose up on take-off", 14), down: angle("Nose down on landing", 24), speed: SPEED } },
  slap: { name: "Tail slap", who: "Whale on hover: the whole body tilts around the nose", params: { strength: factor("Strength ×"), speed: SPEED } },
  jelly: { name: "Jellyfish pulse", who: "Jellyfish", params: { pulse: { label: "Squeeze", unit: "", min: 0, max: 0.4, step: 0.01, def: 0.08 }, speed: SPEED } },
  fountain: { name: "Fountain", who: "Whale that mostly buys: a jet over the blowhole", params: { speed: SPEED } },
  hull: { name: "Hull pitch", who: "Shark (mechanical): the rigid hull rocks", params: { angle: angle("Angle", 1.4, 10), speed: SPEED } },
  rudders: { name: "Rudders", who: "Shark (mechanical): four rudders, stepped", params: { angle: angle("Angle", 7, 30), speed: SPEED } },
  prop: { name: "Propeller", who: "Shark (mechanical): spin", params: { speed: SPEED } },
};

const fail = (message) => Object.assign(new Error(message), { code: 400 });

/** Значения всех движений по умолчанию: { bob: { amp: 1, speed: 1 }, … }. */
export const defaultMotions = () => Object.fromEntries(Object.entries(MOTIONS).map(([id, m]) => [id, Object.fromEntries(Object.entries(m.params).map(([k, p]) => [k, p.def]))]));

/**
 * Значения из запроса или хранилища → полный набор. Пропущенное берётся по умолчанию; неизвестное движение или параметр, не число и
 * значение вне границ — ошибка с кодом 400 (strict) или тихая правка до границы и по умолчанию (иначе).
 */
export function cleanMotions(input, { strict = true } = {}) {
  const out = defaultMotions();
  if (input == null) return out;
  if (typeof input !== "object" || Array.isArray(input)) throw fail("motions must be an object");
  for (const [id, vals] of Object.entries(input)) {
    const m = Object.hasOwn(MOTIONS, id) ? MOTIONS[id] : null;
    if (!m) { if (strict) throw fail("unknown motion: " + String(id).slice(0, 40)); continue; }
    if (vals == null || typeof vals !== "object" || Array.isArray(vals)) { if (strict) throw fail(`motion ${id} must be an object`); continue; }
    for (const [k, v] of Object.entries(vals)) {
      const p = Object.hasOwn(m.params, k) ? m.params[k] : null;
      if (!p) { if (strict) throw fail(`unknown parameter ${id}.${String(k).slice(0, 40)}`); continue; }
      const x = typeof v === "number" ? v : NaN;
      if (!Number.isFinite(x)) { if (strict) throw fail(`${id}.${k} must be a number`); continue; }
      if (strict && (x < p.min || x > p.max)) throw fail(`${id}.${k} must be between ${p.min} and ${p.max}`);
      out[id][k] = Math.min(p.max, Math.max(p.min, x));
    }
  }
  return out;
}

/* ── 3. Сборка CSS движений ────────────────────────────────────────────────────────────────────────────────────── */

const n = (v) => String(+Number(v).toFixed(3));
const mul = (f) => (f === 1 ? "" : " * " + n(f));                                      // множитель в calc, у единицы не пишется
const dur = (base, sp) => (sp === 1 ? base : "calc(" + base + " / " + n(sp) + ")");   // период, поделённый на скорость
const lead0 = (s) => s.replace(/^0\./, ".");

/**
 * Кусочки CSS движений по значениям (cleanMotions). Имена кусочков — это строки из CSS фигур в bay-fig.js, которые раньше были вписаны
 * числами; при значениях по умолчанию каждый кусочек равен прежней строке. Значения должны пройти cleanMotions: сюда попадают только числа.
 */
export function motionParts(values) {
  const v = values;
  const bobD = dur("var(--d,4s)", v.bob.speed), waveD = dur("var(--w,2.4s)", v.wave.speed), slapD = dur(".95s", v.slap.speed);
  const rd = v.rudders.angle;
  return {
    bobRule: `.bay-bob{animation:bay-bob ${bobD} ease-in-out infinite;animation-delay:var(--s,0s)}`,
    bobKey: `@keyframes bay-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(calc(var(--a,2px) * var(--k,1)${mul(v.bob.amp)}))}}`,
    waveRule: `.bay-st{position:absolute;inset:0;animation:bay-wave ${waveD} ease-in-out infinite;animation-delay:var(--wd,0s);pointer-events:none}`,
    waveKey: `@keyframes bay-wave{0%,100%{transform:translateY(calc(var(--wa,0px) * -1${mul(v.wave.amp)}))}50%{transform:translateY(${v.wave.amp === 1 ? "var(--wa,0px)" : "calc(var(--wa,0px) * " + n(v.wave.amp) + ")"})}}`,
    slapRule: `.bay-slap{animation:bay-bob ${bobD} ease-in-out infinite,bay-tilt ${slapD} ease-in-out 1;animation-delay:var(--s,0s),0s;transform-origin:var(--po,95% 50%)}`,
    slapStRule: `.bay-slap .bay-st{animation:bay-wave ${waveD} ease-in-out infinite,bay-slap ${slapD} ease-in-out 1;animation-delay:var(--wd,0s),var(--sd,0s)}`,
    tiltKey: `@keyframes bay-tilt{0%{rotate:var(--pitch,0deg)}22%{rotate:calc(var(--pitch,0deg) + ${n(3 * v.slap.strength)}deg * var(--k,1))}45%{rotate:calc(var(--pitch,0deg) - ${n(8 * v.slap.strength)}deg * var(--k,1))}70%{rotate:calc(var(--pitch,0deg) + ${n(1.5 * v.slap.strength)}deg * var(--k,1))}100%{rotate:var(--pitch,0deg)}}`,
    flipRule: `.bay-flip{animation:bay-flip ${dur("var(--w,2.4s)", v.flip.speed)} ease-in-out infinite}`,
    flipKey: `@keyframes bay-flip{0%,100%{transform:rotate(calc(-${n(v.flip.angle)}deg * var(--k,1)))}50%{transform:rotate(calc(${n(v.flip.angle)}deg * var(--k,1)))}}`,
    fishRule: `.bay-fish{animation:bay-bob ${bobD} ease-in-out infinite,bay-dart ${dur("var(--dart,2.6s)", v.dart.speed)} ease-out infinite;animation-delay:var(--s,0s)}`,
    dartKey: `@keyframes bay-dart{0%,100%{translate:0 0}12%{translate:calc(var(--a,2px) * ${n(v.dart.dist)}) 0}}`,
    jpulseRule: `.bay-jpulse{transform-origin:50% 14%;animation:bay-jpulse ${dur("var(--w,3s)", v.jelly.speed)} ease-in-out infinite;animation-delay:var(--s,0s)}`,
    jpulseKey: `@keyframes bay-jpulse{0%,100%{transform:scale(1,1)}50%{transform:scale(${n(1 + v.jelly.pulse)},${lead0(n(1 - v.jelly.pulse))})}}`,
    fbodyRule: `.bay-fbody{transform-origin:56% 50%;animation:bay-fbody ${dur("var(--w,0.8s)", v.body.speed)} ease-in-out infinite;animation-delay:calc(var(--s,0s) - var(--w,0.8s) * 0.5)}`,
    ftailRule: `.bay-ftail{transform-origin:23% 50%;animation:bay-ftail ${dur("var(--w,0.8s)", v.tail.speed)} ease-in-out infinite;animation-delay:calc(var(--s,0s) - var(--w,0.8s) * 0.28)}`,
    fbodyKey: `@keyframes bay-fbody{0%,100%{transform:rotate(calc(-${n(v.body.angle)}deg * var(--k,1)))}50%{transform:rotate(calc(${n(v.body.angle)}deg * var(--k,1)))}}`,
    ftailKey: `@keyframes bay-ftail{0%,100%{transform:rotate(calc(-${n(v.tail.angle)}deg * var(--k,1)))}50%{transform:rotate(calc(${n(v.tail.angle)}deg * var(--k,1)))}}`,
    leapRule: `.bay-leap{animation:bay-bob ${bobD} ease-in-out infinite,bay-leap ${dur("var(--lp,8s)", v.leap.speed)} ease-in-out infinite;animation-delay:var(--s,0s)}`,
    leapKey: `@keyframes bay-leap{0%,76%{translate:0 0;rotate:var(--pitch,0deg)}84%{translate:0 calc(var(--lh,14px) * -0.8);rotate:calc(var(--pitch,0deg) - ${n(v.leap.up)}deg)}90%{translate:0 calc(var(--lh,14px) * -1);rotate:var(--pitch,0deg)}96%{translate:0 calc(var(--lh,14px) * -0.3);rotate:calc(var(--pitch,0deg) + ${n(v.leap.down)}deg)}100%{translate:0 0;rotate:var(--pitch,0deg)}}`,
    fountDur: dur("3.2s", v.fountain.speed),
    hullDur: dur("2.4s", v.hull.speed),
    hullKey: `@keyframes bay-mpitch{0%,50%,100%{transform:rotate(0) translateY(0)}25%{transform:rotate(-${n(v.hull.angle)}deg) translateY(-.5%)}75%{transform:rotate(${n(v.hull.angle)}deg) translateY(.5%)}}`,
    rudDur: dur("1.2s", v.rudders.speed),
    rudKeys: `@keyframes bay-mr-a{from{transform:rotate(-${n(rd)}deg)}to{transform:rotate(${n(rd)}deg)}}@keyframes bay-mr-b{from{transform:rotate(-${n(rd * 5 / 7)}deg)}to{transform:rotate(${n(rd * 5 / 7)}deg)}}@keyframes bay-mr-c{from{transform:rotate(-${n(rd * 3 / 7)}deg)}to{transform:rotate(${n(rd * 3 / 7)}deg)}}`,
    spinRule: `.bay-mspin{animation:bay-mspin ${dur(".9s", v.prop.speed)} linear infinite}.bay-mg1{opacity:.32;animation-delay:-.87s}.bay-mg2{opacity:.18;animation-delay:-.84s}`,
  };
}

/* ── 4. Картинки и стили, из которых состоят фигуры (для атласа: вес и нагрузка) ───────────────────────────────── */

/** Файлы каждого вида в assets/img/bay: базовые имена без суффикса набора. Кит и акула собраны из частей. */
export const FIGURE_FILES = {
  whale: ["whale-fin-back", "whale-body", "whale-fin-front"],
  dolphin: ["dolphin"],
  fish: ["fish"],
  "mech-shark": ["mech-shark", "mech-shark-fintop", "mech-shark-finbot", "mech-shark-pect", "mech-shark-dorsal", "mech-prop"],
  "mech-barracuda": ["mech-barracuda"],
  "mech-drone": ["mech-drone"],
  "mech-jelly": ["mech-jelly"],
};
/** Наборы картинок и суффикс имени файла: светлый (его и грузит сайт), золотой («мои кошельки»), тёмный (сайт им не пользуется) и золотой тёмный. */
export const FILE_SETS = { light: "", mine: "-mine", dark: "-dark", mineDark: "-mine-dark" };
/** Имена анимаций и классов, по которым в CSS фигур находятся правила каждого движения: сколько байт стилей оно занимает. */
export const MOTION_CSS = {
  bob: ["bay-bob"], wave: ["bay-wave"], flip: ["bay-flip"], tail: ["bay-ftail"], body: ["bay-fbody"], dart: ["bay-dart"], leap: ["bay-leap"],
  slap: ["bay-tilt", "bay-slap"], jelly: ["bay-jpulse"], fountain: ["bay-jet", "bay-spray"], hull: ["bay-mpitch"], rudders: ["bay-mr-a", "bay-mr-b", "bay-mr-c"], prop: ["bay-mspin"],
};
/** CSS по верхнему уровню: список блоков «правило» и «@keyframes/@media целиком». */
export function cssBlocks(css) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) { out.push(css.slice(from, i + 1)); from = i + 1; }
  }
  return out;
}
/** Байты стилей каждого движения: сумма блоков CSS, где упомянуты его анимации (общий блок, например .bay-fish, считается у каждого из его движений). */
export function motionBytes(css, enc = (s) => new TextEncoder().encode(s).length) {
  const blocks = cssBlocks(css);
  return Object.fromEntries(Object.entries(MOTION_CSS).map(([id, names]) => [id, blocks.filter((b) => names.some((n) => b.includes(n))).reduce((n, b) => n + enc(b), 0)]));
}

/** Какие движения у какого вида (по MOTIONS.who): нужно, чтобы выдать в архиве исходников только свои. */
export const SPECIES_MOTIONS = {
  whale: ["bob", "wave", "flip", "slap", "fountain"],
  dolphin: ["bob", "tail", "body", "dart", "leap"],
  fish: ["bob", "tail", "body", "dart"],
  "mech-shark": ["bob", "hull", "rudders", "prop"],
  "mech-barracuda": ["bob", "tail", "body", "dart"],
  "mech-drone": ["bob", "tail", "body", "dart"],
  "mech-jelly": ["bob", "jelly"],
};
