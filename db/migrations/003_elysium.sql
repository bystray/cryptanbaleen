-- Сеть Elysium (L2 Kinetiq поверх HyperEVM, chain id 99901): токены в каталоге могут быть и из неё.
alter table baleen.tokens drop constraint if exists tokens_chain_check;
alter table baleen.tokens add constraint tokens_chain_check check (chain in ('robinhood', 'solana', 'elysium'));
