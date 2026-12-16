/* Живой кит в шапке карты: первые 24 секунды сцены по кругу (плавание, захват криля, фильтрация).
   Без кнопок. Вне экрана, в скрытой вкладке и при «уменьшить движение» стоит. */
import { baseFrame } from "./scene.js";

const LOOP = 24, STEP = 1000 / 24;
/* поле кадра обрезано до кита с раскрытой пастью, чтобы шапка не росла из-за пустоты */
const VIEW = "-6 34 716 424";
const host = document.querySelector("[data-whale]");
if (host) {
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = "<style>svg{display:block;width:100%;height:auto}</style><div></div>";
  const stage = root.querySelector("div");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let time = 0, last = null, raf = 0, seen = true;
  const draw = () => {
    stage.innerHTML = baseFrame(time)
      .replace('viewBox="-18 -1 782 503.96"', 'viewBox="' + VIEW + '"')
      .replace('width="1440" height="928"', 'width="716" height="424"');
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (last === null) { last = now; return; }
    if (now - last < STEP - 1) return;
    time = (time + Math.min(200, now - last) / 1000) % LOOP;
    last = now; draw();
  };
  const update = () => {
    const run = seen && !document.hidden && !still.matches;
    if (run && !raf) { last = null; raf = requestAnimationFrame(tick); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  draw();
  new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; update(); }).observe(host);
  document.addEventListener("visibilitychange", update);
  still.addEventListener("change", () => { if (still.matches) { time = 0; draw(); } update(); });
  update();
}
