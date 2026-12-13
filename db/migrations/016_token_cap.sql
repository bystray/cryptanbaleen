-- Раздел Tokens: капитализация (для порога Max cap), из того же ответа DexScreener, что и цена.
alter table baleen.token_verdicts
  add column cap double precision;                -- долларов; null — пула нет или неизвестна
