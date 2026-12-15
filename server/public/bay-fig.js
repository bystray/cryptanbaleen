/**
 * cryptan.club — фигуры «Залива»: кит и рыбка.
 *
 * Общий модуль для закрытого монитора (app/longs.html) и публичной страницы /longs/<slug>. Фигура — слои-картинки из
 * assets/img/bay (обычные и золотые для моих кошельков): тело режется на полосы, которые качаются волной, плавники
 * кита вращаются отдельно, рыбка плывёт иначе — быстрый взмах хвоста и рывки. Всё движение — CSS (transform), скрипт
 * только раскладывает слои и считает параметры. Стили подключаются сами при первой фигуре.
 *
 * Состояние фигуры — по её входу относительно рынка (bayVit): ниже рынка — бодрее и зелёное свечение, выше — тусклее,
 * прозрачнее и медленнее, в BAY_REACH раз дороже рынка почти замирает и переворачивается. Мои кошельки остаются золотыми,
 * у них меняется только движение.
 *
 *   bayFigure({ whale, pct, mine, tip, entry, rate, index, onOpen })  → <div class="bay-fig">
 *     whale   кит или рыбка
 *     pct     доля эмиссии, %: от неё размер (bayW)
 *     mine    мой кошелёк (золотые картинки, без состояния)
 *     tip     подпись (aria-label и title)
 *     entry   цена входа, rate — цена сейчас, в одних единицах: по ним состояние
 *     index   номер фигуры в отрисовке: от него фаза и скорость, чтобы стая не качалась в такт
 *     onOpen  по клику и Enter/пробелу вызывается onOpen(фигура); без него фигура не кликабельна
 *     idle    фигура участвует в автопоказе (случайный кит сам показывает пузырь и монеты); нужен onOpen
 *     dolphin бывший кит (пик позиции от 1 % эмиссии, сейчас меньше): дельфин, свои картинки dolphin*.webp, те же сегменты и шарниры, что у рыбки
 *     mech    механический вид вместо рыбки: "shark" (крупный, как кит), "barracuda" (средний, как дельфин), "drone" (мелкий, как рыбка); те же сегменты и шарниры, что у рыбки
 *     gone    механическая фигура уже вышла (остаток мал против пика): бледнее
 *     dir     направление по сделкам периода, { fountain: bool, pitch: градусы, leap: bool (прыжок дельфина) }: перекос в покупки — фонтан над дыхалом кита, перекос в продажи — нос вниз на pitch; нужен whale
 *     act     активность кошелька за период, 0…1 (доля от самого активного токена): от неё скорость и размах; 0 — фигура замирает; без неё движение по входу
 *     hint    текст пузыря у некликабельной фигуры (при наведении она всё равно реагирует: кит бьёт хвостом, крупный сыплет монеты)
 */

const num = (v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v));

export const BAY_K = 70;            // ширина фигуры в px = BAY_K × √(доля эмиссии, %)
const BAY_IMG = "/assets/img/bay/";
/* Два набора картинок: светлый (плоские цвета с контуром, для светлого фона) и тёмный (неоновый, для тёмного). Выбор по теме сайта; при её
   переключении фигуры пересобираются (rebuild). Кит: тело, передний и задний грудные плавники в общем кадре 320×156 (якоря плавников, % кадра, у
   наборов разные). Рыбка — одна картинка, которую режем на сегменты: head — неподвижная передняя часть (от left %), mid — корпус (inset справа/слева, %),
   tail — хвост (inset справа, %); шарниры mid и tail — pivot, % ширины. */
const BAY_ART = {
  light: {
    whale: { ratio: 156 / 320, strips: 10, amp: 0.029, fins: { front: [64.2, 64.7], back: [71.4, 76.5] } },
    fish: { ratio: 54 / 168, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    dolphin: { ratio: 66 / 168, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-shark": { ratio: 174 / 346, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-barracuda": { ratio: 57 / 240, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-drone": { ratio: 84 / 168, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-jelly": { ratio: 283 / 192 },   // медуза: «источник токенов не разобран», одна картинка без сегментов
  },
  dark: {
    whale: { ratio: 156 / 320, strips: 10, amp: 0.029, fins: { front: [54.2, 55.6], back: [66.0, 66.5] } },
    fish: { ratio: 65 / 168, head: 58, mid: [40, 38], tail: 58, pivot: [58, 41] },
    dolphin: { ratio: 66 / 168, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-shark": { ratio: 166 / 346, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-barracuda": { ratio: 56 / 240, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-drone": { ratio: 88 / 168, head: 55, mid: [44, 19], tail: 73, pivot: [56, 23] },
    "mech-jelly": { ratio: 283 / 192 },
  },
};
/* Вид фигуры: кит, дельфин (бывший кит), рыбка и три механических (mech: "shark" | "barracuda" | "drone", картинки mech-<вид>*.webp). */
const speciesOf = (whale, dolphin, mech) => (whale ? "whale" : mech ? "mech-" + mech : dolphin ? "dolphin" : "fish");
const artOf = (whale, dark, dolphin, mech) => BAY_ART[dark ? "dark" : "light"][speciesOf(whale, dolphin, mech)];
/** Тёмной темы на сайте нет: фигуры всегда из светлого набора. */
export const bayIsDark = () => {
  return false; // на сайте только светлая тема
};
export const BAY_REACH = 8;
/* Неподвижная фигурка для строки списка: те же картинки, что у фигур, ширина зависит только от вида (строки одной высоты).
   kind: whale, dolphin, fish, mech-shark, mech-barracuda, mech-drone; свои кошельки золотые */
const ICON_W = { whale: 40, dolphin: 32, fish: 28, "mech-shark": 36, "mech-barracuda": 40, "mech-drone": 26 };
export function bayIcon(kind, mine) {
  const box = document.createElement("span"), gold = mine ? "-mine" : "";
  box.className = "bay-icon";
  box.style.width = ICON_W[kind] + "px";
  box.style.height = Math.round(ICON_W[kind] * BAY_ART.light[kind].ratio) + "px";
  for (const src of kind === "whale" ? ["whale-fin-back", "whale-body", "whale-fin-front"] : [kind]) {
    const img = document.createElement("img");
    img.src = BAY_IMG + src + gold + ".webp";
    img.alt = "";
    img.draggable = false;
    box.appendChild(img);
  }
  return box;
}
const BAY_WHALE_FIX = 0.924;   // √(0,1478 / 0,1731): площадь силуэта кита на единицу ширины² больше, чем у рыбки; с поправкой равные доли занимают равную площадь

const CSS = [
  ".bay-bob{animation:bay-bob var(--d,4s) ease-in-out infinite;animation-delay:var(--s,0s)}",
  /* Фигура — слои-картинки: тело режется на полосы, каждая качается по вертикали со сдвигом фазы к носу (волна), плавники кита
     вращаются вокруг основания и едут вместе с телом. Амплитуда и скорость — от живости --k. */
  ".bay-loss{filter:saturate(var(--sat,1));opacity:var(--op,1)}",
  ".bay-fig{position:relative}.bay-fig img{position:absolute;left:0;top:0;width:100%;height:auto;max-width:none;pointer-events:none;user-select:none}",
  ".bay-st{position:absolute;inset:0;animation:bay-wave var(--w,2.4s) ease-in-out infinite;animation-delay:var(--wd,0s);pointer-events:none}",
  /* Удар хвостом при наведении: весь кит поворачивается вокруг носа (свойство rotate, поверх качания на transform): взмах хвоста вверх,
     резко вниз, отскок. Поворот цельный, поэтому тело не рвётся. Сверху на полосы хвоста добавлен небольшой хлёст (translate): полосы
     смещаются мало и почти одинаково, иначе на стыках появляются ступеньки. --sg = -1 у перевёрнутого кита. */
  ".bay-slap{animation:bay-bob var(--d,4s) ease-in-out infinite,bay-tilt .95s ease-in-out 1;animation-delay:var(--s,0s),0s;transform-origin:var(--po,95% 50%)}",
  ".bay-slap .bay-st{animation:bay-wave var(--w,2.4s) ease-in-out infinite,bay-slap .95s ease-in-out 1;animation-delay:var(--wd,0s),var(--sd,0s)}",
  "@keyframes bay-tilt{0%{rotate:var(--pitch,0deg)}22%{rotate:calc(var(--pitch,0deg) + 3deg * var(--k,1))}45%{rotate:calc(var(--pitch,0deg) - 8deg * var(--k,1))}70%{rotate:calc(var(--pitch,0deg) + 1.5deg * var(--k,1))}100%{rotate:var(--pitch,0deg)}}",
  "@keyframes bay-slap{0%{translate:0 0}22%{translate:0 calc(var(--wa,0px) * -0.8 * var(--sg,1))}45%{translate:0 calc(var(--wa,0px) * 2 * var(--sg,1))}70%{translate:0 calc(var(--wa,0px) * -0.4 * var(--sg,1))}100%{translate:0 0}}",
  ".bay-flip{animation:bay-flip var(--w,2.4s) ease-in-out infinite}",
  /* Рыбка плывёт иначе, чем кит: корпус и хвост — цепочка из двух шарниров, хвост бьёт быстро и размашисто, корпус гнётся чуть-чуть,
     а сама фигура ходит рывками (бросок вперёд и медленное скольжение). Хвост запаздывает за корпусом: так выглядит волна. */
  ".bay-fish{animation:bay-bob var(--d,4s) ease-in-out infinite,bay-dart var(--dart,2.6s) ease-out infinite;animation-delay:var(--s,0s)}",
  ".bay-seg{position:absolute;inset:0;pointer-events:none}",
  ".bay-jpulse{transform-origin:50% 14%;animation:bay-jpulse var(--w,3s) ease-in-out infinite;animation-delay:var(--s,0s)}",
  "@keyframes bay-jpulse{0%,100%{transform:scale(1,1)}50%{transform:scale(1.08,.92)}}",
  ".bay-fbody{transform-origin:56% 50%;animation:bay-fbody var(--w,0.8s) ease-in-out infinite;animation-delay:calc(var(--s,0s) - var(--w,0.8s) * 0.5)}",
  ".bay-ftail{transform-origin:23% 50%;animation:bay-ftail var(--w,0.8s) ease-in-out infinite;animation-delay:calc(var(--s,0s) - var(--w,0.8s) * 0.28)}",
  "@keyframes bay-fbody{0%,100%{transform:rotate(calc(-4deg * var(--k,1)))}50%{transform:rotate(calc(4deg * var(--k,1)))}}",
  "@keyframes bay-ftail{0%,100%{transform:rotate(calc(-13deg * var(--k,1)))}50%{transform:rotate(calc(13deg * var(--k,1)))}}",
  /* Прыжок дельфина (dir.leap, перекос в покупки): раз в несколько секунд дугой над водой, нос вверх на взлёте и вниз на спуске. Вместо рывка bay-dart:
     у обоих анимируется translate, а прыгающему дельфину рывки не нужны. Поворот входит в keyframes вместе с --pitch, как у bay-tilt. Высота дуги --lh. */
  ".bay-leap{animation:bay-bob var(--d,4s) ease-in-out infinite,bay-leap var(--lp,8s) ease-in-out infinite;animation-delay:var(--s,0s)}",
  "@keyframes bay-leap{0%,76%{translate:0 0;rotate:var(--pitch,0deg)}84%{translate:0 calc(var(--lh,14px) * -0.8);rotate:calc(var(--pitch,0deg) - 14deg)}90%{translate:0 calc(var(--lh,14px) * -1);rotate:var(--pitch,0deg)}96%{translate:0 calc(var(--lh,14px) * -0.3);rotate:calc(var(--pitch,0deg) + 24deg)}100%{translate:0 0;rotate:var(--pitch,0deg)}}",
  "@keyframes bay-dart{0%,100%{translate:0 0}12%{translate:calc(var(--a,2px) * 2) 0}}",
  "@keyframes bay-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(calc(var(--a,2px) * var(--k,1)))}}",
  "@keyframes bay-wave{0%,100%{transform:translateY(calc(var(--wa,0px) * -1))}50%{transform:translateY(var(--wa,0px))}}",
  "@keyframes bay-flip{0%,100%{transform:rotate(calc(-8deg * var(--k,1)))}50%{transform:rotate(calc(8deg * var(--k,1)))}}",
  /* Подсказка над кликабельной фигурой («Want to see my trades?») и монеты изо рта кита: один общий слой в <body>, чтобы её не обрезали
     контейнеры и не ломали filter/transform самой фигуры. */
  ".bay-hint{position:fixed;z-index:60;left:0;top:0;max-width:240px;white-space:pre-line;padding:6px 10px;border-radius:10px;border:1px solid var(--border-strong,#d6dbe8);background:var(--bg-surface,#fff);color:var(--text-primary,#16213a);font:500 12px/1.3 system-ui,sans-serif;box-shadow:var(--shadow-2,0 4px 14px rgba(20,30,60,.18));pointer-events:none;opacity:0;transition:opacity .15s}",
  ".bay-hint.is-on{opacity:1}",
  ".bay-hint-pos{display:grid;grid-template-columns:auto auto;gap:1px 12px;white-space:normal;margin-bottom:5px;padding-bottom:5px;border-bottom:1px solid var(--border,#e4e7ee);font-size:11px;font-weight:400;color:var(--text-secondary,#5b6478)}",
  ".bay-hint-pos b{font-size:12px;font-weight:500;text-align:right;color:var(--text-primary,#16213a)}",
  ".bay-hint-why{grid-column:1 / -1;margin-top:2px;font-size:11.5px;line-height:1.35;color:var(--text-primary,#16213a)}",
  ".bay-hint-pos b.mut{font-weight:400;color:var(--text-muted,#8a93a6)}",
  ".bay-hint::after{content:\"\";position:absolute;left:var(--ax,50%);width:8px;height:8px;margin-left:-4px;background:inherit;border:inherit;transform:rotate(45deg);bottom:-5px;border-top:0;border-left:0}",
  ".bay-hint.is-below::after{bottom:auto;top:-5px;border:inherit;border-bottom:0;border-right:0}",
  ".bay-hint.is-side-r::after,.bay-hint.is-side-l::after{left:auto;margin-left:0;bottom:auto;top:var(--ay,50%);margin-top:-4px;border:inherit}",
  ".bay-hint.is-free::after{display:none}",
  ".bay-hint.is-side-r::after{left:-5px;border-top:0;border-right:0}",
  ".bay-hint.is-side-l::after{right:-5px;border-bottom:0;border-left:0}",
  ".bay-coin{position:fixed;z-index:59;left:0;top:0;width:11px;height:11px;margin:-5.5px 0 0 -5.5px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe9a3,#f5b301 60%,#b07a00);border:1px solid #8a5f00;pointer-events:none}",
  ".bay-gone{opacity:.45;filter:grayscale(.7)}",
  /* Направление по сделкам периода (параметр dir): перекос в продажи опускает нос (--pitch, поворот вокруг центра), перекос в покупки даёт фонтан над дыхалом.
     Поворот отдельным свойством rotate, поверх качания на transform; при ударе хвостом он входит в keyframes bay-tilt. */
  ".bay-pitch{rotate:var(--pitch,0deg);transform-origin:var(--po,50% 50%)}",
  /* Фонтан кита — выдох: быстрый столб вверх (b), потом капли разлетаются дугами в стороны и оседают (i); цикл 3,2 с: выдох и пауза до следующего.
     --fh — высота струи, --dx — куда летит капля, --fl — задержка капли. */
  ".bay-fount{position:absolute;left:70%;top:24%;width:0;height:0;pointer-events:none}",
  ".bay-fount b{position:absolute;left:-5px;top:calc(var(--fh,24px) * -1);width:10px;height:var(--fh,24px);clip-path:polygon(40% 100%,60% 100%,100% 0,0 0);background:#62b8e0;transform-origin:50% 100%;opacity:0;animation:bay-jet 3.2s ease-out infinite}",
  ".bay-fount i{position:absolute;left:-2px;top:-2px;width:4px;height:4px;border-radius:50%;background:#62b8e0;opacity:0;animation:bay-spray 3.2s ease-out infinite;animation-delay:var(--fl,0s)}",
  "@keyframes bay-jet{0%{transform:scaleY(0);opacity:0}10%{transform:scaleY(1);opacity:1}28%{transform:scaleY(.9);opacity:.95}42%{transform:scaleY(.35);opacity:0}100%{transform:scaleY(0);opacity:0}}",
  "@keyframes bay-spray{0%,9%{transform:translate(0,calc(var(--fh,24px) * -.7));opacity:0}15%{opacity:1}32%{transform:translate(calc(var(--dx,0px) * .55),calc(var(--fh,24px) * var(--fy,-1.1)));opacity:1}56%{transform:translate(var(--dx,0px),calc(var(--fh,24px) * -.05));opacity:0}100%{transform:translate(var(--dx,0px),calc(var(--fh,24px) * -.05));opacity:0}}",
  /* сделок за период нет: фигура замерла, анимации на паузе (на хвост кита при наведении это не действует: удар хвостом отдельный класс) */
  ".bay-still:not(.bay-slap),.bay-still:not(.bay-slap) *{animation-play-state:paused!important}",
  ".bay-mhull{position:absolute;left:0;top:0;right:0;bottom:0;transform-origin:55% 50%;animation:bay-mpitch 2.4s ease-in-out infinite;animation-delay:var(--s,0s)}",
  "@keyframes bay-mpitch{0%,50%,100%{transform:rotate(0) translateY(0)}25%{transform:rotate(-1.4deg) translateY(-.5%)}75%{transform:rotate(1.4deg) translateY(.5%)}}",
  ".bay-mrud{animation-duration:1.2s;animation-timing-function:steps(4,end);animation-iteration-count:infinite;animation-direction:alternate}",
  "@keyframes bay-mr-a{from{transform:rotate(-7deg)}to{transform:rotate(7deg)}}@keyframes bay-mr-b{from{transform:rotate(-5deg)}to{transform:rotate(5deg)}}@keyframes bay-mr-c{from{transform:rotate(-3deg)}to{transform:rotate(3deg)}}",
  ".bay-mr-pc{animation-name:bay-mr-a}.bay-mr-ft{animation-name:bay-mr-b;animation-direction:alternate-reverse}.bay-mr-fb{animation-name:bay-mr-b}.bay-mr-dr{animation-name:bay-mr-c;animation-delay:-.4s}",
  ".bay-mprop{position:absolute;transform:scaleX(.3);pointer-events:none}.bay-mprop img{position:absolute;left:0;top:0;width:100%;height:100%;max-width:none}",
  "@keyframes bay-mspin{to{transform:rotate(360deg)}}",
  ".bay-mspin{animation:bay-mspin .9s linear infinite}.bay-mg1{opacity:.32;animation-delay:-.87s}.bay-mg2{opacity:.18;animation-delay:-.84s}",
  ".bay-mwake{position:absolute;width:0;height:0;pointer-events:none}",
  ".bay-mwake i{position:absolute;left:0;top:0;width:var(--b,5px);height:var(--b,5px);margin:calc(var(--b,5px)/-2) 0 0 calc(var(--b,5px)/-2);box-sizing:border-box;border:1px solid rgba(100,155,200,.75);background:rgba(235,246,252,.55);border-radius:50%;opacity:0;animation:bay-mwk .8s linear infinite;animation-delay:var(--d,0s)}",
  ".bay-mwake b{position:absolute;left:0;top:0;width:18px;height:2px;margin-top:-1px;border-radius:1px;background:rgba(120,170,210,.7);opacity:0;animation:bay-mwk .5s linear infinite;animation-delay:var(--d,0s)}",
  ".bay-mdark .bay-mwake i{border-color:rgba(150,205,255,.8);background:rgba(110,160,230,.28)}.bay-mdark .bay-mwake b{background:rgba(140,200,255,.7)}",
  "@keyframes bay-mwk{0%{opacity:.9;transform:translate(0,0) scale(.5)}100%{opacity:0;transform:translate(calc(var(--L,60px)*-1),var(--y,0px)) scale(1.5)}}",
  ".bay-gone .bay-mhull,.bay-gone .bay-mrud,.bay-gone .bay-mspin{animation:none}.bay-gone .bay-mwake{display:none}",
  "@media (prefers-reduced-motion:reduce){.bay-mhull,.bay-mrud,.bay-mspin{animation:none}.bay-mwake{display:none}}",
  "@media (prefers-reduced-motion:reduce){.bay-bob,.bay-st,.bay-flip,.bay-fish,.bay-jpulse,.bay-fbody,.bay-ftail,.bay-slap,.bay-leap,.bay-slap .bay-st{animation:none}}",
].join("");

let themeWatch = false;
const watchTheme = () => {
  if (themeWatch || typeof MutationObserver !== "function") return;
  themeWatch = true;
  new MutationObserver(() => { for (const el of document.querySelectorAll(".bay-fig")) if (el.__bayRebuild) el.__bayRebuild(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
};

/** Подключает стили фигур в <head> один раз. Вызывается из bayFigure сама; снаружи нужна, если стили нужны раньше первой фигуры. */
export const injectBayStyles = () => {
  watchTheme();
  if (document.getElementById("bay-fig-css")) return;
  const st = document.createElement("style");
  st.id = "bay-fig-css";
  st.textContent = CSS;
  document.head.appendChild(st);
};

/** Ширина фигуры в px по доле эмиссии. */
export const bayW = (pct, whale) => Math.max(whale ? 10 : 24, Math.round(BAY_K * Math.sqrt(pct) * (whale ? BAY_WHALE_FIX : 1)));
/* Механические виды рисованы вытянутыми (барракуда) или приземистыми (дрон), на равной ширине они выглядят мельче рыбки: добавляем масштаб, чтобы видимая площадь была сопоставима. */
const MECH_SCALE = { shark: 1.08, barracuda: 1.7, drone: 1.6 };
/* Акула-подлодка собрана из слоёв (mech-shark*.webp): корпус с валом, четыре руля и винт mech-prop*.webp. Шарниры рулей и центр винта в процентах кадра
   (scripts/export_mech_parts.py). Корпус жёсткий, качается целиком (тангаж), рули поворачиваются ступенчато, винт крутится в своей плоскости. */
const MECH_RIG = {
  shark: {"light": {"pivots": {"dorsal": [56.7, 29.16], "pect": [53.09, 72.28], "fintop": [30.41, 46.41], "finbot": [30.41, 66.94]}, "prop": {"cx": 3.71, "cy": 58.32, "d": 23.71}}, "dark": {"pivots": {"dorsal": [58.25, 37.42], "pect": [56.7, 74.41], "fintop": [30.11, 52.9], "finbot": [30.51, 67.53]}, "prop": {"cx": 9.07, "cy": 58.06, "d": 23.71}}},
};
/* Медуза высокая (высота 1,47 ширины): по ширине как у рыбки она втрое выше. Берём 0,62 от ширины и держим в пределах 26–66 px (высота 38–97 px), чтобы большой кошелёк не рисовался великаном. */
export const bayMechW = (pct, mech) => (mech === "jelly" ? Math.max(26, Math.min(66, Math.round(bayW(pct) * 0.62))) : Math.round(bayW(pct) * (MECH_SCALE[mech] || 1)));

/** Живость фигуры по входу относительно рынка: k — скорость и размах, a — выраженность (0…1), plus — в плюсе (true), в минусе (false) или неизвестно (null). */
export const bayVit = (entry, rate) => {
  const r0 = num(rate);
  const e = num(entry);
  if (!(r0 > 0) || !(e > 0)) return { k: 1, a: 0, plus: null };
  const r = Math.log(e / r0) / Math.log(BAY_REACH);
  if (r <= 0) { const g = Math.min(1, -r); return { k: 1 + 0.5 * g, a: g, plus: true }; }
  const x = Math.min(1, r);
  return { k: Math.max(0.08, 1 - 0.92 * x), a: x, plus: false };
};

/* Подсказка и монеты. Показываются через 150 мс после наведения мыши (чтобы проводка по стае не запускала всё подряд) или при фокусе с клавиатуры;
   одновременно только одна. На сенсорных экранах наведения нет: касание сразу открывает сделки. */
const HINT_TEXT = "Want to see my trades?";   // по умолчанию, у кликабельной фигуры; у некликабельной (например «это вы») текст свой — параметр hint
let hintEl = null;
let hintOwner = null;
let hintTimer = 0;
const spitAt = new WeakMap();
/* Автопоказ: у фигур с параметром idle время от времени случайный кит из тех, что сейчас целиком на экране, сам показывает пузырь, бьёт хвостом и
   сыплет монеты. Это подсказка «меня можно нажать» там, где нет наведения (телефон) и где её никто не ищет. Не показываем, пока открыта подсказка
   от пользователя, вкладка скрыта или включено «меньше движения»; после первого же наведения мыши или касания кита автопоказ выключается совсем,
   и не больше IDLE_MAX раз за загрузку страницы. */
const IDLE_MAX = 8;
const idleFigs = new Set();
let idleTimer = 0;
let idleCount = 0;
let idleStop = false;
let hintAuto = false;
const idleTick = () => {
  idleTimer = 0;
  if (idleStop || idleCount >= IDLE_MAX) return;
  if (!document.hidden && !hintOwner && !matchMedia("(prefers-reduced-motion:reduce)").matches) {
    const vis = [...idleFigs].filter((f) => {
      if (!f.el.isConnected) { idleFigs.delete(f); return false; }
      const r = f.el.getBoundingClientRect();
      return r.width > 0 && r.top >= 8 && r.bottom <= innerHeight - 8 && r.left >= 0 && r.right <= innerWidth;
    });
    if (vis.length) {
      const f = vis[Math.floor(Math.random() * vis.length)];
      idleCount++;
      showHint(f.el, f.fx, f.text, true);
      setTimeout(() => hideHint(f.el), 2800);
    }
  }
  idleTimer = setTimeout(idleTick, 6000 + Math.random() * 5000);
};
const idleStart = () => { if (!idleTimer && !idleStop) idleTimer = setTimeout(idleTick, 2500); };
const idleOff = () => { idleStop = true; clearTimeout(idleTimer); idleTimer = 0; };
/* автопоказ не должен висеть над страницей, которая уехала при прокрутке: пузырь закреплён по экрану */
window.addEventListener("scroll", () => { if (hintAuto && hintOwner) hideHint(); }, { passive: true });

const hideHint = (owner) => {
  clearTimeout(hintTimer);
  if (owner && hintOwner !== owner) return;
  hintOwner = null;
  if (hintEl) hintEl.classList.remove("is-on");
};
/* Пузырь по требованию страницы (на телефоне первый тап по фигуре: наведения там нет). Текст — основная строка, первая строка от страницы — setBayHintExtra. */
export const showBayHint = (fig, text) => showHint(fig, null, text);
export const hideBayHint = (fig) => hideHint(fig);
/** Монеты вылетают изо рта кита (нос справа) и падают вниз по дуге; один раз за показ подсказки. */
const spitCoins = (r, mouth, lag) => {
  if (!document.body.animate || matchMedia("(prefers-reduced-motion:reduce)").matches) return;
  const x0 = r.left + r.width * 0.95;
  const y0 = r.top + r.height * mouth;
  for (let c = 0; c < 6; c++) {
    const n = document.createElement("span");
    n.className = "bay-coin";
    document.body.appendChild(n);
    const dx = 8 + Math.random() * 22 + c * 3;
    const up = 10 + Math.random() * 14;
    const fall = 46 + Math.random() * 34;
    const a = n.animate([
      { transform: "translate(" + x0 + "px," + y0 + "px) scale(.5)", opacity: 0 },
      { transform: "translate(" + (x0 + dx * 0.5) + "px," + (y0 - up) + "px) scale(1)", opacity: 1, offset: 0.3 },
      { transform: "translate(" + (x0 + dx * 0.85) + "px," + (y0 + fall * 0.8) + "px) scale(.95)", opacity: 1, offset: 0.8 },
      { transform: "translate(" + (x0 + dx) + "px," + (y0 + fall) + "px) scale(.9)", opacity: 0 },
    ], { duration: 750 + Math.random() * 300, delay: lag + c * 70, easing: "cubic-bezier(.3,.1,.6,1)", fill: "backwards" });
    a.onfinish = () => n.remove();
    a.oncancel = () => n.remove();
  }
};
/* Первая строка пузыря от страницы (например «Сделок за 3 дн: 4»): приходит позже наведения, когда загрузятся данные.
   Пока строки нет — пузырь как был; пришла в уже открытый пузырь — он перерисовывается на месте. */
const hintExtra = new WeakMap();
const hintBase = new WeakMap();
/* Блок сверху пузыря: «Вход, кап.» и «Остаток» (строки уже отформатированы страницей; null — нет значения). Как и строка выше, приходит от страницы. */
const hintHead = new WeakMap();
export const setBayHintHead = (fig, head) => { if (head) hintHead.set(fig, head); else hintHead.delete(fig); };
export const setBayHintExtra = (fig, line) => {
  if (line) hintExtra.set(fig, line); else hintExtra.delete(fig);
  if (line && hintOwner === fig && hintEl && hintEl.classList.contains("is-on") && hintBase.has(fig)) showHint(fig, null, hintBase.get(fig), hintAuto);
};
/* Что пузырь не должен закрывать: открытая карточка связей в заливе и всплывающие плашки сделок. Страница отдаёт функцию, возвращающую элемент, список элементов или null */
let hintAvoid = () => null;
export const setBayHintAvoid = (fn) => { hintAvoid = fn; };
const showHint = (fig, fx, text, auto = false) => {
  /* у фигуры с открытой карточкой всё уже в карточке: пузырь не нужен */
  if (fig.classList.contains("lm-card")) return hideHint();
  hintBase.set(fig, text);
  if (hintExtra.has(fig)) text = hintExtra.get(fig) + "\n" + text;
  if (!hintEl) {
    hintEl = document.createElement("div");
    hintEl.className = "bay-hint";
    hintEl.setAttribute("aria-hidden", "true");   // у фигуры уже есть роль «кнопка» и подпись
    document.body.appendChild(hintEl);
  }
  hintEl.textContent = "";
  const head = hintHead.get(fig);
  if (head) {
    const g = document.createElement("div");
    g.className = "bay-hint-pos";
    for (const [label, val] of [["Entry, cap", head.entry], ["Balance", head.left]]) {
      const l = document.createElement("span");
      l.textContent = label;
      const v = document.createElement("b");
      v.textContent = val == null ? "unknown" : val;
      if (val == null) v.className = "mut";
      g.append(l, v);
    }
    if (head.why) {   // откуда токены (у механиков и неразобранных): отдельная строка под входом и остатком
      const w = document.createElement("div");
      w.className = "bay-hint-why";
      w.textContent = "From: " + head.why;
      g.appendChild(w);
    }
    hintEl.appendChild(g);
  }
  hintEl.appendChild(document.createTextNode(text));
  hintOwner = fig;
  hintAuto = auto;
  const r = fig.getBoundingClientRect();
  const hw = hintEl.offsetWidth;
  const hh = hintEl.offsetHeight;
  /* сбоку от фигуры, а не над ней: сверху пузырь закрывал овалы сделок соседней строки. Справа, если влезает, иначе слева; узкий экран — как раньше, сверху/снизу */
  const cy = r.top + r.height / 2;
  const roomR = innerWidth - r.right - 8 >= hw + 10;
  const roomL = r.left - 8 >= hw + 10;
  hintEl.classList.remove("is-below", "is-side-r", "is-side-l", "is-free");
  /* рядом открыта карточка: сначала пробуем над фигурой, затем сбоку и снизу — первое место, где пузырь её не закрывает */
  const avoid = [hintAvoid()].flat().filter(Boolean), boxes = avoid.map((e) => e.getBoundingClientRect());
  if (boxes.length) {
    /* общий прямоугольник — для мест «вплотную»; сама проверка идёт по каждому элементу отдельно */
    const card = { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)), top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
    const cx = r.left + r.width / 2, ax = Math.max(8, Math.min(innerWidth - hw - 8, cx - hw / 2)), ay = Math.max(8, Math.min(innerHeight - hh - 8, cy - hh / 2));
    const above = ["", ax, r.top - hh - 10, r.top - hh - 10 >= 8], right = ["is-side-r", r.right + 10, ay, roomR];
    /* рядом с плашками сделок пузырь по возможности остаётся на своём обычном месте справа, рядом с карточкой связей — сначала над фигурой */
    const plates = avoid.every((e) => e.classList.contains("lm-bay-tr"));
    const spots = [...(plates ? [right, above] : [above, right]), ["is-side-l", r.left - hw - 10, ay, roomL], ["is-below", ax, r.bottom + 10, r.bottom + 10 + hh <= innerHeight - 8],
      /* у самой фигуры места нет — пузырь встаёт вплотную к карточке, без стрелки */
      ["is-free", ax, card.top - hh - 8, card.top - hh - 8 >= 8], ["is-free", card.left - hw - 8, ay, card.left - hw - 8 >= 8], ["is-free", card.right + 8, ay, card.right + 8 + hw <= innerWidth - 8]];
    /* сколько площади пузырь в этом месте закрыл бы; свободного нет — берётся место, где меньше всего */
    const covered = ([, x, y]) => boxes.reduce((n, b) => n + Math.max(0, Math.min(x + hw, b.right) - Math.max(x, b.left)) * Math.max(0, Math.min(y + hh, b.bottom) - Math.max(y, b.top)), 0);
    const [cls, x, y] = spots.filter((p) => p[3]).sort((p, q) => covered(p) - covered(q))[0] ?? spots[0];
    if (cls) hintEl.classList.add(cls);
    hintEl.style.setProperty("--ax", Math.max(14, Math.min(hw - 14, cx - x)) + "px");
    hintEl.style.setProperty("--ay", Math.max(12, Math.min(hh - 12, cy - y)) + "px");
    hintEl.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
  } else if (roomR || roomL) {
    const y = Math.max(8, Math.min(innerHeight - hh - 8, cy - hh / 2));
    hintEl.classList.add(roomR ? "is-side-r" : "is-side-l");
    hintEl.style.setProperty("--ay", Math.max(12, Math.min(hh - 12, cy - y)) + "px");
    hintEl.style.transform = "translate(" + Math.round(roomR ? r.right + 10 : r.left - hw - 10) + "px," + Math.round(y) + "px)";
  } else {
    const cx = r.left + r.width / 2;
    const x = Math.max(8, Math.min(innerWidth - hw - 8, cx - hw / 2));
    const below = r.top - hh - 10 < 8;
    hintEl.classList.toggle("is-below", below);
    hintEl.style.setProperty("--ax", Math.max(14, Math.min(hw - 14, cx - x)) + "px");
    hintEl.style.transform = "translate(" + Math.round(x) + "px," + Math.round(below ? r.bottom + 10 : r.top - hh - 10) + "px)";
  }
  hintEl.classList.add("is-on");
  /* кит качается под неподвижной мышью, и браузер заново шлёт pointerenter: удар и монеты не чаще раза в несколько секунд на кита */
  if (fx && performance.now() - (spitAt.get(fig) || -1e9) > 3500) {
    spitAt.set(fig, performance.now());
    fig.classList.remove("bay-slap");
    void fig.offsetWidth;   // перезапуск анимации, если класс ещё не снят
    fig.classList.add("bay-slap");
    setTimeout(() => fig.classList.remove("bay-slap"), 1300);
    if (fx.mouth) spitCoins(r, fx.mouth, 380);
  }
};

export const bayFigure = ({ whale, pct, mine, tip, entry, rate, index, onOpen, hint, openHint, idle, dolphin, mech, gone, act, dir }) => {
  injectBayStyles();
  let dark = bayIsDark();
  let A = artOf(whale, dark, dolphin, mech);
  const vit = bayVit(entry, rate);
  if (vit.plus != null) tip += vit.plus ? " · in profit" : " · in loss";
  /* Движение: при заданной активности act (0…1, доля от самого активного кошелька токена) оно от неё, а не от входа: √act, чтобы слабая активность
     не пропадала; act = 0 — сделок за период нет, фигура замирает (анимация на паузе). Без act (нет адреса или данных) движение как раньше, по входу.
     Вид (тусклость, свечение, переворот) по-прежнему от входа: vit. */
  const still = act != null && !(act > 0);
  const mk = act == null ? vit.k : still ? 0.2 : 0.2 + Math.sqrt(Math.min(1, act));
  const slow = 0.35 + 0.65 * mk;   // мёртвая фигура не только слабее качается, но и медленнее
  const w = mech && !whale ? bayMechW(pct, mech) : bayW(pct, whale);
  let h = Math.round(w * A.ratio);
  const i = index;
  const sfx = () => (mine ? "-mine" : "") + (dark ? "-dark" : "");   // имя картинки: слой + «-mine» (золотой) + «-dark» (тёмный набор)
  const T = (whale ? 2.4 : 0.72 + (i % 3) * 0.12) / slow;   // период взмаха, с: у рыбки в три раза быстрее, чем у кита
  const base = -(i * 0.9);                                // у каждой фигуры своя фаза
  /* состояние: тусклость и прозрачность у убыточных, зелёное свечение у прибыльных; мои кошельки не трогаем */
  let filter = "";
  let loss = "";
  if (!mine && vit.plus === false) loss = ";--sat:" + (0.25 + 0.75 * vit.k) + ";--op:" + (0.55 + 0.45 * vit.k);
  if (!mine && vit.plus === true) filter = "drop-shadow(0 0 " + ((whale ? 4 : 3) + (whale ? 5 : 3) * vit.a).toFixed(1) + "px rgba(30,158,94," + (0.35 + 0.45 * vit.a).toFixed(2) + "))";
  const s = document.createElement("div");
  s.className = "bay-fig " + (whale || mech === "shark" || mech === "jelly" ? "bay-bob" : "bay-fish") + (loss ? " bay-loss" : "") + (dolphin && !whale ? " bay-dolphin" : "") + (mech && !whale ? " bay-mech" : "") + (gone ? " bay-gone" : "") + (still ? " bay-still" : "") + (dir && dir.pitch ? " bay-pitch" : "") + (dir && dir.leap && !whale && !mech ? " bay-leap" : "");
  s.setAttribute("role", "img");
  s.setAttribute("aria-label", tip);
  s.title = onOpen || hint ? "" : tip;   // у кликабельной фигуры вместо нативной подсказки — пузырь; подпись остаётся в aria-label
  s.style.cssText = "width:" + w + "px;height:" + h + "px;--k:" + mk + ";--d:" + (((whale ? 5.5 : 3.2) + (i % 3) * 0.7) / slow) + "s;--s:" + base + "s;--a:" + (whale ? "1.5px" : "2px") + ";--w:" + T + "s;--dart:" + ((2.2 + (i % 4) * 0.45) / slow).toFixed(2) + "s" +
    (filter ? ";filter:" + filter : "") + loss + (vit.k < 0.2 ? ";scale:1 -1;--sg:-1" : "") + (dir && dir.pitch ? ";--pitch:" + dir.pitch.toFixed(1) + "deg;--po:50% 50%" : "") + (dir && dir.leap ? ";--lp:" + ((7 + (i % 4) * 1.1) / slow).toFixed(2) + "s;--lh:" + Math.round(Math.max(12, w * 0.45)) + "px" : "");
  if (onOpen || hint) {
    const text = onOpen ? (openHint || HINT_TEXT) : hint;
    s.setAttribute("tabindex", "0");
    if (onOpen) {
      const open = () => onOpen(s);
      s.setAttribute("role", "button");
      s.addEventListener("click", open);
      s.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    }
    const fx = whale ? { mouth: w >= 48 ? (vit.k < 0.2 ? 0.55 : 0.45) : 0 } : null;   // кит бьёт хвостом; крупный ещё выплёвывает монеты, мелкие и рыбки — только подсказка
    if (idle && onOpen && whale) { idleFigs.add({ el: s, fx, text }); idleStart(); }
    s.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { idleOff(); clearTimeout(hintTimer); hintTimer = setTimeout(() => showHint(s, fx, text), 150); } });
    s.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hideHint(s); });   // после касания pointerleave приходит сразу за pointerup: пузырь держит страница
    s.addEventListener("focus", () => { if (s.matches(":focus-visible")) showHint(s, null, text); });
    s.addEventListener("blur", () => hideHint(s));
    if (onOpen) s.addEventListener("click", () => { idleOff(); hideHint(s); });
  }
  const img = (src, parent, style) => {
    const n = document.createElement("img");
    n.src = BAY_IMG + src + ".webp";
    n.alt = "";
    n.draggable = false;
    n.decoding = "async";
    if (style) n.style.cssText = style;
    parent.appendChild(n);
    return n;
  };
  const amp = whale ? w * A.amp * Math.min(mk, 1.4) : 0;   // размах хвоста кита, px
  const env = (xf) => Math.pow(1 - xf, 1.6);             // 0 у носа, максимум у хвоста
  const layer = (xf) => {   // слой, который качается на волне в точке xf (0 — хвост, 1 — нос)
    const n = document.createElement("div");
    n.className = "bay-st";
    n.style.cssText = "--wa:" + (amp * env(xf)).toFixed(2) + "px;--wd:" + (xf * 0.9 * T + base).toFixed(2) + "s;--sd:" + ((1 - xf) * 0.12).toFixed(2) + "s";
    s.appendChild(n);
    return n;
  };
  const fin = (name, anchor, reverse) => {   // плавник едет на волне тела в своей точке и вращается вокруг основания
    const fi = img("whale-fin-" + name + sfx(), layer(anchor[0] / 100), "transform-origin:" + anchor[0] + "% " + anchor[1] + "%" + (reverse ? ";animation-direction:reverse" : ""));
    fi.className = "bay-flip";
  };
  const buildMechShark = () => {
    const R = MECH_RIG.shark[dark ? "dark" : "light"];
    const sf = sfx();
    s.classList.toggle("bay-mdark", dark);
    const hull = document.createElement("div");
    hull.className = "bay-mhull";
    s.appendChild(hull);
    const layerImg = (name, cls, pv) => {
      const im = img("mech-shark" + name + sf, hull, pv ? "transform-origin:" + pv[0] + "% " + pv[1] + "%" : "");
      if (cls) im.className = cls;
    };
    layerImg("");
    layerImg("-fintop", "bay-mrud bay-mr-ft", R.pivots.fintop);
    layerImg("-finbot", "bay-mrud bay-mr-fb", R.pivots.finbot);
    layerImg("-pect", "bay-mrud bay-mr-pc", R.pivots.pect);
    layerImg("-dorsal", "bay-mrud bay-mr-dr", R.pivots.dorsal);
    const pd = (R.prop.d / 100) * w;
    const px = (R.prop.cx / 100) * w;
    const py = (R.prop.cy / 100) * h;
    const prop = document.createElement("div");
    prop.className = "bay-mprop";
    prop.style.cssText = "width:" + pd.toFixed(1) + "px;height:" + pd.toFixed(1) + "px;left:" + (px - pd / 2).toFixed(1) + "px;top:" + (py - pd / 2).toFixed(1) + "px";
    for (const k of [2, 1, 0]) {   // позади два призрака предыдущих положений (размытие движения), сверху чёткий кадр
      const p = img("mech-prop" + sf, prop, "");
      p.className = "bay-mspin" + (k ? " bay-mg" + k : "");
    }
    hull.appendChild(prop);
    const wake = document.createElement("div");
    wake.className = "bay-mwake";
    wake.style.cssText = "left:" + (px - pd * 0.18).toFixed(1) + "px;top:" + py.toFixed(1) + "px;--L:" + Math.round(w * 0.26) + "px";
    const B = [[0, -3, 5], [0.13, 5, 7], [0.27, -7, 4], [0.4, 2, 8], [0.53, 8, 5], [0.67, -5, 6], [0.8, 0, 4], [0.93, 6, 6]];
    for (const [d, y, b] of B) {
      const i = document.createElement("i");
      i.style.cssText = "--d:" + d.toFixed(2) + "s;--y:" + y + "px;--b:" + Math.max(2, Math.round(b * w / 346)) + "px";
      wake.appendChild(i);
    }
    for (const [d, y] of [[0.05, -10], [0.3, 9], [0.55, -4], [0.8, 12]]) {
      const b = document.createElement("b");
      b.style.cssText = "--d:" + d.toFixed(2) + "s;--y:" + y + "px";
      wake.appendChild(b);
    }
    hull.appendChild(wake);
  };
  const build = () => {
    s.textContent = "";
    if (mech === "shark" && !whale) { buildMechShark(); return; }
    if (mech === "jelly" && !whale) { img("mech-jelly" + (dark ? "-dark" : ""), s, "").className = "bay-jpulse"; return; }
    if (whale) {
      fin("back", A.fins.back, true);
      const n = A.strips;
      for (let k = 0; k < n; k++) {   // k = 0 — хвост (слева), k = n − 1 — нос
        const l = (k / n) * 100;
        const r = Math.max(0, 100 - ((k + 1) / n) * 100 - (k < n - 1 ? 0.6 : 0));   // стыки чуть перекрываем, чтобы не было просветов
        img("whale-body" + sfx(), layer((k + 0.5) / n), "clip-path:inset(0 " + r.toFixed(2) + "% 0 " + l.toFixed(2) + "%)");
      }
      fin("front", A.fins.front, false);
      if (dir && dir.fountain) {   // перекос в покупки: фонтан над дыхалом (столб и капли дугами), высота от размера кита
        const f = document.createElement("div");
        f.className = "bay-fount";
        f.style.setProperty("--fh", Math.max(18, Math.min(52, Math.round(w * 0.42))) + "px");
        f.appendChild(document.createElement("b"));
        for (let k = 0; k < 8; k++) {
          const d = document.createElement("i");
          const side = k % 2 ? 1 : -1;
          d.style.cssText = "--dx:" + (side * (7 + Math.floor(k / 2) * 6)) + "px;--fy:" + (-(0.85 + ((k * 37) % 5) * 0.12)).toFixed(2) + ";--fl:" + (0.04 * ((k * 3) % 8)).toFixed(2) + "s";
          f.appendChild(d);
        }
        s.appendChild(f);
      }
      return;
    }
    /* голова и передняя часть неподвижны; средняя часть качается на шарнире pivot[0], хвост — внутри неё на шарнире pivot[1] */
    const src = speciesOf(false, dolphin, mech) + sfx();
    const seg = (cls, parent, clip, origin) => {
      const d = document.createElement("div");
      d.className = "bay-seg " + cls;
      d.style.transformOrigin = origin + "% 50%";
      parent.appendChild(d);
      if (clip) img(src, d, "clip-path:inset(0 " + clip[0] + "% 0 " + clip[1] + "%)");
      return d;
    };
    const front = document.createElement("div");
    front.className = "bay-seg";
    s.appendChild(front);
    img(src, front, "clip-path:inset(0 0 0 " + A.head + "%)");
    const mid = seg("bay-fbody", s, A.mid, A.pivot[0]);
    seg("bay-ftail", mid, [A.tail, 0], A.pivot[1]);
  };
  build();
  /* смена темы сайта: другой набор картинок и другие шарниры, поэтому пересобираем содержимое (анимации начнутся заново) */
  s.__bayRebuild = () => {
    const now = bayIsDark();
    if (now === dark) return;
    dark = now;
    A = artOf(whale, dark, dolphin, mech);
    h = Math.round(w * A.ratio);
    s.style.height = h + "px";
    build();
  };
  return s;
};
