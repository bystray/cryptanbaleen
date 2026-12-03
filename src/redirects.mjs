/* Переходы со старых адресов на новые (включаются при переезде: BALEEN_REDIRECT_OLD=1).
   /bay.html?t=<токен> → /bay/<токен>, /?t=<токен> → /bay/<токен>/positions, /me.html → /me.
   Остальные параметры (mine, w, …) переносятся как есть. Без токена старые страницы ведут на карту /sea. */
const KEY = /^[\w-]+$/;

/** Куда перенаправить старый адрес; null — адрес не старый и остаётся как есть. */
export function oldRedirect(pathname, search = "") {
  const q = new URLSearchParams(search), t = q.get("t");
  const withKey = t && KEY.test(t);
  if (pathname !== "/" && pathname !== "/bay.html" && pathname !== "/index.html" && pathname !== "/me.html") return null;
  if (pathname === "/me.html") return "/me" + (search || "");
  q.delete("t");
  const rest = q.toString() ? "?" + q.toString() : "";
  if (!withKey) return pathname === "/bay.html" || pathname === "/index.html" || pathname === "/" ? "/sea" : null;
  return (pathname === "/bay.html" ? "/bay/" + t : "/bay/" + t + "/positions") + rest;
}
