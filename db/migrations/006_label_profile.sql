-- Категория меток «Профиль в соцсети» (profile): публичный пользователь платформы вроде fomo.family, часто с несколькими кошельками.
-- Список категорий проверяется в базе, поэтому ограничение пересоздаётся с новым значением; существующие метки не меняются.
alter table baleen.user_labels drop constraint user_labels_category_check;
alter table baleen.user_labels add constraint user_labels_category_check
  check (category in ('mine', 'friend', 'team', 'bot', 'service', 'suspect', 'profile', 'other'));
