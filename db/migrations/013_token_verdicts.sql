-- Белый список раздела Tokens: у какого токена есть рынок (по DexScreener) и что отметил администратор.
-- Пишет и читает только сайт под ролью-владельцем, наружу через Supabase таблица не открыта.
create table baleen.token_verdicts (
  chain      text not null check (chain in ('robinhood', 'elysium', 'solana')),
  token      text not null,                            -- EVM в нижнем регистре, Solana как есть
  good       boolean not null,                         -- в белом списке
  manual     boolean not null default false,           -- решил администратор: проверка не перетирает
  liquidity  double precision not null default 0,      -- долларов в лучшем пуле на момент проверки
  checked_at timestamptz not null default now(),
  primary key (chain, token)
);

alter table baleen.token_verdicts enable row level security;
