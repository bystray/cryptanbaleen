-- Профиль в соцсети — свойство метки, а не её тип: у метки появляется поле profile (ссылка на профиль), тип остаётся ролью
-- (команда, наблюдение, бот…). Кошельки с одной ссылкой на профиль — один человек, раздел «Кошельки» показывает их вместе.
alter table baleen.user_labels add column profile text not null default '' check (length(profile) <= 300);

-- Перенос меток категории «Профиль в соцсети»: ссылка fomo.family уходит в profile; где ссылки не было, а в заметке
-- стоит «fomo_family», ссылка собирается из названия (без приписки «Team»), и заметка-пометка очищается.
update baleen.user_labels set
  profile = case
    when link ~* '^https://(www\.)?fomo\.family/' then link
    when note = 'fomo_family' then 'https://fomo.family/profile/' || regexp_replace(name, '\s+team$', '', 'i')
    else '' end
  where category = 'profile';
update baleen.user_labels set link = '' where category = 'profile' and profile <> '' and link = profile;
update baleen.user_labels set note = '' where category = 'profile' and profile <> '' and note = 'fomo_family';

-- Роль «Команда токена» была записана в названии или заметке: «… Team», «кошелёк команды».
update baleen.user_labels set category = 'team', name = regexp_replace(name, '\s+team$', '', 'i'), updated_at = now()
  where category = 'profile' and (name ~* '\steam$' or note ~* 'команд');
