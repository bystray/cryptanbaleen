/* Вода в шапке карты: планктон множится, а кит плавает и ест, когда его становится много.
   Кит — векторная сцена (scene.js), планктон — точки на отдельном холсте поверх него и под текстом.
   Вне экрана и в скрытой вкладке всё стоит; при «уменьшить движение» остаётся неподвижный кит без планктона. */
import { baseFrame, calm, smile } from "./scene.js";

const STEP = 1000 / 24;
/* поле кадра обрезано до кита с раскрытой пастью */
const VIEW = "-6 34 716 424";

/* прирост планктона в секунду = случайность × (ARRIVE + BREED × N × (1 − N / LIMIT)); пороги — тоже числа точек */
const LIMIT = 150, ARRIVE = 0.2, BREED = 0.05;
const COME = 35, HUNGRY = 90, BITE = 0.7, LEFT_AFTER_SMILE = 10, START = 40;
/* еда: участок сцены 3…22 с проигрывается за 10 с; улыбка: 19.25…25.2 с той же сцены */
const EAT_FROM = 3, EAT_TO = 22, EAT_SPEED = 1.9, GLOW_AT = 19.25, SMILE_END = 25.2;
/* пасть в координатах сцены: перед мордой, у входа и внутри */
const AHEAD = [40, 225], INSIDE = [215, 215];

const host = document.querySelector("[data-whale]");
if (host) start(host);

function start(host) {
  const strip = host.closest(".strip");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<style>svg{display:block;width:100%;height:auto;overflow:visible}</style><div></div>";
  const stage = root.querySelector("div");
  const water = document.createElement("canvas");
  water.className = "whale-water";
  water.setAttribute("aria-hidden", "true");
  strip.prepend(water);
  const g = water.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  const dots = [];
  let width = 0, height = 0, size = 1, box = null, hidden = [];
  let body = 0, act = 0, state = "calm", since = 0, opacity = 1;
  let meals = 0, smileOn = 5 + Math.floor(Math.random() * 4);
  let chance = 1, chanceLeft = 4, debt = 0;
  let last = null, raf = 0, seen = true;

  /* ---- размеры ---- */
  function measure() {
    const s = strip.getBoundingClientRect(), h = host.getBoundingClientRect();
    const narrow = innerWidth <= 760;
    size = innerWidth <= 900 ? 0.4 : 1; // на узком экране точек меньше, ритм тот же
    box = { x: h.left - s.left, y: h.top - s.top, k: h.width / 716 };
    width = s.width;
    height = narrow ? Math.min(s.height, box.y + h.height + 8) : s.height;
    const d = Math.min(devicePixelRatio || 1, 2);
    water.width = Math.round(width * d); water.height = Math.round(height * d);
    water.style.width = width + "px"; water.style.height = height + "px";
    g.setTransform(d, 0, 0, d, 0, 0);
    /* под буквами и цифрами точки бледнее */
    hidden = [...strip.querySelectorAll("h1, .tt p, .fun")].map((el) => {
      const r = el.getBoundingClientRect();
      return [r.left - s.left - 6, r.top - s.top - 4, r.right - s.left + 6, r.bottom - s.top + 4];
    });
  }
  const at = ([x, y]) => [box.x + (x + 6) * box.k, box.y + (y - 34) * box.k];

  /* ---- планктон ---- */
  const rand = (a, b) => a + Math.random() * (b - a);
  function add(x, y, vx, vy, born) {
    dots.push({ x, y, vx, vy, age: born ? 0 : 9, seed: rand(0, 6.3), r: rand(1.3, 2.3), meal: false });
  }
  function arrive() { add(-3, rand(8, height - 8), rand(8, 18), rand(-4, 4), false); }
  function split() {
    const free = dots.filter((d) => !d.meal);
    if (!free.length) return arrive();
    const p = free[Math.floor(Math.random() * free.length)];
    const vx = rand(-9, 9), vy = rand(-9, 9);
    add(p.x, p.y, p.vx + vx, p.vy + vy, true);
    p.vx -= vx; p.vy -= vy; p.age = 0;
  }
  function grow(dt) {
    if (state === "smile") return; // пока кит тает, вода затихает
    if ((chanceLeft -= dt) <= 0) { chanceLeft = 4; chance = rand(0.5, 1.5); }
    const n = dots.length / size;
    const breed = Math.max(0, BREED * n * (1 - n / LIMIT));
    debt += chance * (ARRIVE + breed) * size * dt;
    while (debt >= 1) { debt--; if (Math.random() < ARRIVE / (ARRIVE + breed)) arrive(); else split(); }
  }
  function drift(d, dt) {
    d.age += dt;
    d.vx += (12 - d.vx) * 0.25 * dt + rand(-9, 9) * dt; // общее течение слева направо
    d.vy += -d.vy * 0.4 * dt + rand(-9, 9) * dt;
    d.x += d.vx * dt; d.y += d.vy * dt;
    if (d.x > width + 4) d.x = -3;
    if (d.x < -4) d.x = width + 3;
    if (d.y < 4) { d.y = 4; d.vy = Math.abs(d.vy); }
    if (d.y > height - 4) { d.y = height - 4; d.vy = -Math.abs(d.vy); }
  }

  /* после улыбки в воде остаётся горсть: остальные плавно гаснут, пока кит тает */
  function thin() {
    const free = dots.filter((d) => !d.meal);
    free.slice(0, Math.max(0, free.length - Math.round(LEFT_AFTER_SMILE * size))).forEach((d) => { d.fade = 1; });
  }
  function fade(dt) {
    for (let i = dots.length - 1; i >= 0; i--) {
      if (dots[i].fade !== undefined && (dots[i].fade -= dt / 4) <= 0) dots.splice(i, 1);
    }
  }

  /* ---- кит ---- */
  function to(next) { state = next; since = 0; }
  /* еду выбираем заранее: ближайшие к морде точки собираются облачком перед пастью */
  function choose(count) {
    const [mx, my] = at(AHEAD);
    dots.slice().sort((a, b) => Math.hypot(a.x - mx, a.y - my) - Math.hypot(b.x - mx, b.y - my))
      .slice(0, count).forEach((d) => {
        d.meal = true;
        d.spot = [rand(-55, 20) * box.k * 2, rand(-35, 35) * box.k * 2];
        d.sip = rand(0.2, 1); // в какой момент всасывания эту точку затянет
      });
  }
  function hunt() {
    meals++;
    const last = meals >= smileOn;
    choose(Math.round(last ? Math.max(0, dots.length - LEFT_AFTER_SMILE * size) : dots.length * BITE));
    to("gather");
  }
  function pull(d, x, y, time, dt) {
    const k = Math.min(1, dt / Math.max(dt, time));
    d.x += (x - d.x) * k; d.y += (y - d.y) * k;
  }
  function meal(dt) {
    const [ax, ay] = at(AHEAD), [ix, iy] = at(INSIDE);
    for (let i = dots.length - 1; i >= 0; i--) {
      const d = dots[i];
      if (!d.meal) continue;
      const progress = (act - 4.5) / 8; // всасывание: от открытой пасти до глотка
      if (state === "eat" && progress > d.sip) {
        pull(d, ix + d.spot[0] * 0.4, iy + d.spot[1] * 0.4, 0.25, dt);
        if (Math.hypot(d.x - ix - d.spot[0] * 0.4, d.y - iy - d.spot[1] * 0.4) < 6 || act > 17) dots.splice(i, 1);
      } else {
        const left = state === "gather" ? 6 - since : 1;
        pull(d, ax + d.spot[0] + Math.sin(body * 3 + d.seed) * 3, ay + d.spot[1] + Math.cos(body * 2 + d.seed) * 3, left * 0.45, dt);
      }
    }
  }
  function behave(dt) {
    since += dt;
    const n = dots.length / size;
    if (state === "calm") { if (n >= HUNGRY) hunt(); }
    else if (state === "gather") { if (since >= 6) { act = EAT_FROM; to("eat"); } }
    else if (state === "eat") {
      act += dt * EAT_SPEED;
      if (meals >= smileOn && act >= GLOW_AT) { act = GLOW_AT; thin(); to("smile"); }
      else if (act >= EAT_TO) { dots.forEach((d) => { d.meal = false; }); to("calm"); }
    } else if (state === "smile") {
      act += dt * (act > 23.75 && act < 24.4 ? 0.4 : 1); // улыбка чуть задерживается
      opacity = Math.min(1, Math.max(0, (SMILE_END - act) / 0.7));
      if (act >= SMILE_END) { opacity = 0; meals = 0; smileOn = 5 + Math.floor(Math.random() * 4); dots.forEach((d) => { d.meal = false; }); to("gone"); }
    } else if (state === "gone") { if (n >= COME) to("appear"); }
    else if (state === "appear") { opacity = Math.min(1, since / 1.5); if (since >= 1.5) to("calm"); }
    meal(dt);
  }

  /* ---- рисование ---- */
  function whale() {
    stage.style.opacity = opacity;
    if (state === "gone") return;
    const markup = state === "eat" ? baseFrame(act, true, true, body)
      : state === "smile" ? smile(act, true, true, 1, body)
      : calm(body);
    stage.innerHTML = markup.replace('viewBox="-18 -1 782 503.96"', 'viewBox="' + VIEW + '"')
      .replace('width="1440" height="928"', 'width="716" height="424"');
  }
  function sea() {
    g.clearRect(0, 0, width, height);
    for (const d of dots) {
      const under = !d.meal && hidden.some((r) => d.x > r[0] && d.x < r[2] && d.y > r[1] && d.y < r[3]);
      const alpha = (under ? 0.22 : 0.85) * Math.min(1, 0.3 + d.age) * (d.fade === undefined ? 1 : d.fade);
      g.globalAlpha = alpha * 0.25; g.fillStyle = "#ffae44";
      g.beginPath(); g.arc(d.x, d.y, d.r * 2.1, 0, 7); g.fill();
      g.globalAlpha = alpha; g.fillStyle = "#e8761f";
      g.beginPath(); g.ellipse(d.x, d.y, d.r * 1.4, d.r * 0.85, Math.sin(d.seed + body * 2) * 0.7, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }
  function simulate(dt) {
    body = (body + dt) % 24;
    grow(dt);
    for (const d of dots) if (!d.meal) drift(d, dt);
    behave(dt);
    fade(dt);
  }
  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (last === null) { last = now; return; }
    if (now - last < STEP - 1) return;
    simulate(Math.min(0.2, (now - last) / 1000));
    last = now;
    whale(); sea();
  }
  function update() {
    const run = seen && !document.hidden && !still.matches;
    if (run && !raf) { last = null; raf = requestAnimationFrame(tick); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  function reset() {
    measure();
    dots.length = 0; opacity = 1; meals = 0; to("calm");
    if (still.matches) body = 0;
    else for (let i = 0; i < Math.round(START * size); i++) add(rand(0, width), rand(8, height - 8), rand(4, 18), rand(-5, 5), false);
    whale(); sea();
  }

  reset();
  new ResizeObserver(() => {
    measure();
    for (const d of dots) { d.x = Math.min(d.x, width); d.y = Math.min(d.y, height - 4); }
    sea();
  }).observe(strip);
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; update(); }).observe(strip);
  document.addEventListener("visibilitychange", update);
  still.addEventListener("change", () => { reset(); update(); });
  update();

  /* для проверки ритма из консоли: прокрутить время вперёд и посмотреть состояние */
  host.whale = {
    advance(seconds) { for (let t = 0; t < seconds; t += 1 / 24) simulate(1 / 24); whale(); sea(); return this.state(); },
    state: () => ({ state, plankton: dots.length, meals, smileOn, act: +act.toFixed(2), opacity: +opacity.toFixed(2), size }),
  };
}
