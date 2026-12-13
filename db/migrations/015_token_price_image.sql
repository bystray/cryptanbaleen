-- Раздел Tokens: цена (для порога по стоимости) и картинка токена, обе из того же ответа DexScreener, что и ликвидность.
alter table baleen.token_verdicts
  add column price double precision,               -- долларов за монету; null — пула нет или цена неизвестна
  add column image text not null default '';       -- адрес картинки на cdn.dexscreener.com
