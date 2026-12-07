/* Меню сайта одинаково на всех страницах: Chart · Bay · Positions · Bubbles · My wallets.
   Bay и Positions ведут на последний открытый токен (его запоминают Залив и Позиции); пока токена нет — в список бухт на карте.
   Страница токена потом сама ставит ссылки на свой токен. */
(function () {
  var key = null;
  try { key = localStorage.getItem("baleen-last-token"); } catch (e) { /* без запоминания */ }
  if (!key || !/^[\w-]+$/.test(key)) return;
  document.querySelectorAll('a[data-nav][href="/sea#seas"]').forEach(function (a) {
    var k = a.getAttribute("data-nav");
    a.href = k === "pos" ? "/bay/" + key + "/positions" : k === "bub" ? "/bay/" + key + "/bubbles" : k === "dev" ? "/bay/" + key + "/dev" : "/bay/" + key;
  });
})();
