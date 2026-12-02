-- Категория меток «Наблюдение» (watch): кошельки, по которым будет считаться winrate. Раздел «Кошельки» в админке
-- показывает все метки в одном месте. Существующие метки не меняются, пересоздаётся только список категорий.
alter table baleen.user_labels drop constraint user_labels_category_check;
alter table baleen.user_labels add constraint user_labels_category_check
  check (category in ('mine', 'friend', 'team', 'watch', 'bot', 'service', 'suspect', 'profile', 'other'));
create index if not exists user_labels_category on baleen.user_labels (category);
