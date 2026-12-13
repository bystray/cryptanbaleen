-- Остатки помеченных кошельков во всех токенах сети (раздел Tokens на /admin/wallets): последний удачный снимок на кошелёк.
-- Пишет и читает только сайт под ролью-владельцем, наружу через Supabase таблица не открыта.
create table baleen.wallet_holdings (
  wallet     text primary key check (wallet = lower(wallet) or wallet !~ '^0x'),  -- EVM в нижнем регистре, Solana как есть
  tokens     jsonb not null default '[]',        -- [{chain, token, symbol, name, amount}]
  truncated  boolean not null default false,     -- список обрезан по пределу страниц
  fetched_at timestamptz,                        -- null — удачного ответа ещё не было
  error      text not null default ''            -- ошибка последней попытки, пусто после удачной
);

alter table baleen.wallet_holdings enable row level security;
