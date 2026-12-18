/* Вода в шапке карты: планктон приплывает и множится стаями, а кит плавает и ест стаю, что подошла к морде.
   Кит — векторная сцена (scene.js), планктон — точки на отдельном холсте поверх него и под текстом.
   Вне экрана и в скрытой вкладке всё стоит; при «уменьшить движение» остаётся неподвижный кит без планктона. */
import { baseFrame, calm, smile, blinkNow } from "./scene.js";

const STEP = 1000 / 24;
/* поле кадра обрезано до кита с раскрытой пастью */
const VIEW = "-6 34 716 424";

/* прирост планктона в секунду = случайность × (ARRIVE + BREED × N × (1 − N / LIMIT)); пороги — тоже числа точек */
const LIMIT = 150, ARRIVE = 0.2, BREED = 0.05;
const COME = 35, LEFT_AFTER_SMILE = 10, START = 40;
/* стаи: сколько их разом, когда стая делится надвое и сколько отставших надо для новой */
const SWARMS = 4, FEWEST = 3, SPLIT = 45, NEW_SWARM = 8, STRAYS = 0.3;
/* еда не раньше PAUSE с после прошлой и не позже PATIENCE с (тогда стая сама сворачивает к киту); планктона должно быть ENOUGH */
const PAUSE = 18, PATIENCE = 42, ENOUGH = 55, SHARE = 0.45;
/* еда: участок сцены 3…22 с проигрывается за 10 с; улыбка: 19.25…31.5 с той же сцены, в конце она складывается в знак Baleen.fit */
const EAT_FROM = 3, EAT_TO = 22, EAT_SPEED = 1.9, GLOW_AT = 19.25, SMILE_END = 31.5;
/* пасть в координатах сцены: перед мордой и у края кадра, откуда сцена выпускает частицы на ус */
const AHEAD = [40, 225], MOUTH = [3, 235];
/* по часам сцены: точки влетают в пасть с CATCH_FROM по CATCH_FROM + CATCH_SPAN — тогда же сцена сажает планктон на ус */
const CATCH_FROM = 6.6, CATCH_SPAN = 5.2;
/* уход и возвращение кита: тело гаснет до светящихся линий и так же проступает обратно */
const ENTER_TIME = 3;
/* для /admin/figures/guardian: страница-референс играет те же события теми же кадрами */
export { VIEW, EAT_FROM, EAT_TO, EAT_SPEED, GLOW_AT, SMILE_END, ENTER_TIME, effect };
const ease = (v) => { const u = Math.min(1, Math.max(0, v)); return u * u * (3 - 2 * u); };

/* gone: 0 — кит целый, 1 — кита нет */
function effect(group, gone) {
  if (!group || gone <= 0) return;
  const dim = (el, k) => el.setAttribute("opacity", (el.getAttribute("opacity") ?? 1) * k);
  /* сначала гаснет тело, потом контуры, последними — схемы и глаз; при появлении наоборот */
  const fill = ease((0.6 - gone) / 0.55), line = ease((0.85 - gone) / 0.3), core = ease((1 - gone) / 0.3);
  for (const el of group.querySelectorAll("path")) {
    if (el.closest('[id="eye"], [id="circuits"]')) continue;
    dim(el, el.getAttribute("fill") === "none" ? line : fill);
  }
  for (const el of group.querySelectorAll('[id="eye"], [id="circuits"]')) dim(el, core);
}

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

  const dots = [], swarms = [];
  let newcomers = 0;
  let width = 0, height = 0, size = 1, box = null, hidden = [];
  let body = 0, act = 0, state = "calm", since = 0, opacity = 1;
  let meals = 0, smileOn = 5 + Math.floor(Math.random() * 4);
  let chance = 1, chanceLeft = 4, debt = 0;
  let last = null, raf = 0, seen = true, poke = -1;

  /* ---- размеры ---- */
  function measure() {
    const s = strip.getBoundingClientRect(), h = host.getBoundingClientRect();
    const narrow = innerWidth <= 760;
    size = innerWidth <= 900 ? 0.6 : 1; // на узком экране точек меньше, ритм тот же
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
  const free = () => dots.filter((d) => !d.meal);
  const members = (w) => dots.filter((d) => d.swarm === w);
  const most = () => (size < 1 ? 2 : SWARMS);

  function add(x, y, swarm, born) {
    const d = { x, y, vx: rand(8, 18), vy: rand(-4, 4), age: born ? 0 : 9, seed: rand(0, 6.3), r: rand(1.3, 2.3), meal: false };
    dots.push(d);
    if (swarm) join(d, swarm);
    return d;
  }
  /* место внутри стаи: угол, удаление от середины и скорость кружения */
  function join(d, swarm) {
    d.swarm = swarm;
    d.turn = rand(0, 6.3); d.far = Math.sqrt(Math.random()); d.spin = rand(-1.1, 1.1);
  }
  function swarm(x, y) {
    const w = {
      x, y, level: y, age: 0, phase: rand(0, 6.3), wave: rand(0.12, 0.35), rise: rand(8, 30),
      speed: rand(9, 20) * (Math.random() < 0.8 ? 1 : -1), hunted: false,
    };
    swarms.push(w);
    return w;
  }
  const radius = (w) => (7 + 3.5 * Math.sqrt(w.count || 1)) * (size < 1 ? 0.7 : 1);
  function place(d, w, time) {
    const a = d.turn + d.spin * time, r = d.far * radius(w) * (w.hunted ? 0.75 : 1);
    const stretch = 1.25 + 0.35 * Math.sin(w.age * 0.6 + w.phase);
    return [w.x + Math.cos(a) * r * stretch, w.y + Math.sin(a) * r * 0.65];
  }
  function count() { for (const w of swarms) w.count = 0; for (const d of dots) if (d.swarm) d.swarm.count++; }

  /* пришелец из-за края: отстаёт одиночкой или копится в новую стаю */
  function arrive() {
    if (Math.random() < STRAYS || !swarms.length && newcomers < NEW_SWARM * size - 1) {
      newcomers++;
      add(-3, rand(8, height - 8), null, false);
    } else if (++newcomers >= NEW_SWARM * size && swarms.length < most()) {
      const w = swarm(-50, rand(24, height - 24));
      w.speed = Math.abs(w.speed);
      for (let i = 0; i < NEW_SWARM * size; i++) add(w.x + rand(-25, 25), w.y + rand(-15, 15), w, false);
      newcomers = 0;
    }
  }
  function breed() {
    const pool = free();
    if (!pool.length) return arrive();
    const p = pool[Math.floor(Math.random() * pool.length)];
    const home = p.swarm || swarms.find((w) => !w.hunted && Math.hypot(w.x - p.x, w.y - p.y) < 160);
    add(p.x, p.y, home, true);
    p.age = 0;
  }
  function grow(dt) {
    if (state === "smile") return; // пока кит тает, вода затихает
    if ((chanceLeft -= dt) <= 0) { chanceLeft = 4; chance = rand(0.5, 1.5); }
    const n = dots.length / size;
    const birth = Math.max(0, BREED * n * (1 - n / LIMIT));
    debt += chance * (ARRIVE + birth) * size * dt;
    while (debt >= 1) { debt--; if (Math.random() < ARRIVE / (ARRIVE + birth)) arrive(); else breed(); }
  }
  /* стай мало, а одиночек много — они сбиваются в новую стаю вокруг одной из них */
  function flock() {
    const lone = free().filter((d) => !d.swarm);
    if (swarms.length >= Math.min(FEWEST, most()) || lone.length < NEW_SWARM * size) return;
    const c = lone[Math.floor(Math.random() * lone.length)];
    const w = swarm(c.x, Math.min(height - 24, Math.max(24, c.y)));
    lone.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))
      .slice(0, Math.round(NEW_SWARM * 2 * size)).forEach((d) => join(d, w));
  }
  /* тесная стая делится, половинки расходятся по высоте */
  function split() {
    for (const w of swarms.slice()) {
      if (w.hunted || swarms.length >= most()) continue;
      const own = members(w);
      if (own.length <= SPLIT * size && !(swarms.length < most() - 1 && own.length > SPLIT * size / 2)) continue;
      const half = swarm(w.x, w.level);
      half.speed = w.speed * rand(0.55, 0.8);
      half.level = Math.min(height - 24, Math.max(24, w.level + (w.level < height / 2 ? 1 : -1) * rand(30, 70)));
      own.filter((d, i) => i % 2).forEach((d) => join(d, half));
    }
  }
  function migrate(dt) {
    count();
    for (let i = swarms.length - 1; i >= 0; i--) {
      const w = swarms[i];
      if (!w.count) { swarms.splice(i, 1); continue; }
      w.age += dt;
      if (w.hunted) continue;
      w.x += w.speed * dt;
      const aim = w.level + Math.sin(w.age * w.wave * 6.3 * 0.5 + w.phase) * w.rise;
      w.y += (Math.min(height - 14, Math.max(14, aim)) - w.y) * Math.min(1, dt * 0.8);
      const edge = radius(w) * 1.6 + 6;
      const jump = w.x > width + edge ? -(width + edge * 2) : w.x < -edge - 60 ? width + edge * 2 : 0;
      if (jump) { w.x += jump; for (const d of members(w)) d.x += jump; }
    }
    flock();
    split();
    count();
  }
  function drift(d, dt) {
    d.age += dt;
    if (d.swarm) {
      const [x, y] = place(d, d.swarm, body), k = Math.min(1, dt * 1.6);
      d.x += (x - d.x) * k; d.y += (y - d.y) * k;
      return;
    }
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
  /* добыча — целые стаи, начиная с ближней к морде; перед улыбкой — всё, кроме горсти */
  const gap = (w) => { const [x, y] = at(AHEAD); return Math.hypot(w.x - x, w.y - y); };
  function catchPrey(d) {
    d.meal = true;
    d.spot = [rand(-55, 20) * box.k * 2, rand(-35, 35) * box.k * 2];
    d.sip = Math.random(); // в какой момент захвата эту точку затянет
  }
  function hunt() {
    meals++;
    const last = meals >= smileOn;
    let caught = 0;
    const goal = last ? Infinity : dots.length * SHARE;
    for (const w of swarms.slice().sort((a, b) => gap(a) - gap(b))) {
      if (caught >= goal) break;
      w.hunted = true;
      for (const d of members(w)) { catchPrey(d); caught++; }
    }
    if (last) free().slice(LEFT_AFTER_SMILE).forEach(catchPrey);
    to("gather");
  }
  function release() { dots.forEach((d) => { d.meal = false; }); swarms.forEach((w) => { w.hunted = false; }); }
  function pull(d, x, y, time, dt) {
    const k = Math.min(1, dt / Math.max(dt, time));
    d.x += (x - d.x) * k; d.y += (y - d.y) * k;
  }
  function meal(dt) {
    const [ax, ay] = at(AHEAD), [mx, my] = at(MOUTH);
    const left = state === "gather" ? 6 - since : 1;
    /* пойманные стаи сами плывут к пасти */
    for (const w of swarms) {
      if (!w.hunted) continue;
      const k = Math.min(1, dt / Math.max(dt, left * 0.45));
      w.x += (ax - w.x) * k; w.y += (ay - w.y) * k;
    }
    for (let i = dots.length - 1; i >= 0; i--) {
      const d = dots[i];
      if (!d.meal) continue;
      const due = CATCH_FROM + d.sip * CATCH_SPAN;
      if (state === "eat" && act > due) {
        /* дальше эту частицу ведёт сцена: на пластину уса, к основанию и внутрь пасти */
        const x = mx, y = my + d.spot[1] * 0.3;
        pull(d, x, y, 0.15, dt);
        if (Math.hypot(d.x - x, d.y - y) < 8 || act > due + 0.9) dots.splice(i, 1);
      } else if (d.swarm) {
        const [x, y] = place(d, d.swarm, body);
        pull(d, x, y, Math.max(0.3, left * 0.25), dt);
      } else {
        pull(d, ax + d.spot[0], ay + d.spot[1], left * 0.45, dt);
      }
    }
  }
  function behave(dt) {
    since += dt;
    const n = dots.length / size;
    if (state === "calm") {
      const near = swarms.some((w) => gap(w) < (size < 1 ? 80 : 140));
      if (n >= ENOUGH && swarms.length && (since >= PAUSE && near || since >= PATIENCE)) hunt();
    }
    else if (state === "gather") { if (since >= (smileOn <= meals ? 2 : 6)) { act = EAT_FROM; to("eat"); } }
    else if (state === "eat") {
      act += dt * EAT_SPEED;
      if (meals >= smileOn && act >= GLOW_AT) { act = GLOW_AT; thin(); to("smile"); }
      else if (act >= EAT_TO) { release(); to("calm"); }
    } else if (state === "smile") {
      act += dt * (act > 23.75 && act < 24.4 ? 0.4 : 1); // улыбка чуть задерживается
      opacity = Math.min(1, Math.max(0, (SMILE_END - act) / 0.7));
      if (act >= SMILE_END) { opacity = 0; meals = 0; smileOn = 5 + Math.floor(Math.random() * 4); release(); to("gone"); }
    } else if (state === "gone") { if (n >= COME) { opacity = 1; to("appear"); } }
    else if (state === "appear") { if (since >= ENTER_TIME) to("calm"); }
    meal(dt);
  }

  /* ---- рисование ---- */
  function whale() {
    stage.style.opacity = opacity;
    if (state === "gone") return;
    const markup = state === "eat" ? baseFrame(act, true, true, body)
      : state === "smile" ? smile(act, true, true, 1, body, true)
      : state === "appear" ? calm(body).replace("</defs>", '</defs><g class="fx">').replace("</svg>", "</g></svg>")
      : calm(body);
    stage.innerHTML = markup.replace('viewBox="-18 -1 782 503.96"', 'viewBox="' + VIEW + '"')
      .replace('width="1440" height="928"', 'width="716" height="424"');
    if (state === "smile") effect(stage.querySelector("g.fx"), (act - 20.75) / 3);
    if (state === "appear") effect(stage.querySelector("g.fx"), 1 - since / ENTER_TIME);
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
    if (poke >= 0) { poke += dt; if (poke > 1) poke = -1; blinkNow(poke); }
    grow(dt);
    migrate(dt);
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
  /* при входе вода не пустая: несколько стай и одиночки между ними */
  function populate() {
    const flocks = size < 1 ? 1 : 3, total = Math.round(START * size), each = Math.floor(total * 0.8 / flocks);
    for (let f = 0; f < flocks; f++) {
      const w = swarm(width * (f + rand(0.2, 0.8)) / flocks, rand(30, height - 30));
      w.count = each;
      for (let i = 0; i < each; i++) add(w.x, w.y, w, false);
      for (const d of members(w)) [d.x, d.y] = place(d, w, body);
    }
    while (dots.length < total) add(rand(0, width), rand(8, height - 8), null, false);
  }
  function reset() {
    measure();
    dots.length = 0; swarms.length = 0; opacity = 1; meals = 0; newcomers = 0; to("calm");
    if (still.matches) body = 0;
    else populate();
    whale(); sea();
  }

  /* клик по киту: следующая охота — последняя, после неё кит тает в улыбку */
  host.style.cursor = "pointer";
  host.addEventListener("click", () => {
    if (still.matches) return;
    poke = 0; blinkNow(0);
    if (state === "calm") { smileOn = meals + 1; hunt(); }
    else if (state === "gather" || state === "eat") smileOn = Math.min(smileOn, meals);
  });

  reset();
  new ResizeObserver(() => {
    measure();
    for (const d of dots) { d.x = Math.min(d.x, width); d.y = Math.min(d.y, height - 4); }
    for (const w of swarms) { w.level = Math.min(w.level, height - 24); }
    sea();
  }).observe(strip);
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; update(); }).observe(strip);
  document.addEventListener("visibilitychange", update);
  still.addEventListener("change", () => { reset(); update(); });
  update();

  /* для проверки ритма из консоли: прокрутить время вперёд и посмотреть состояние */
  host.whale = {
    advance(seconds) { for (let t = 0; t < seconds; t += 1 / 24) simulate(1 / 24); whale(); sea(); return this.state(); },
    state: () => ({ state, plankton: dots.length, swarms: swarms.map((w) => w.count), meals, smileOn, act: +act.toFixed(2), opacity: +opacity.toFixed(2), size }),
  };
}
