-- =====================================================================
-- Миграция 014: старые названия тропов в отзывах — на новые («враги → возлюбленные» → «Enemies to lovers» и т.п.),
-- чтобы уже отмеченное не осталось отдельно в группе «Свои». Отметки у книг сохраняются.
-- Сайт работает и без неё. Как запустить: Supabase → SQL Editor → весь файл → Run.
-- =====================================================================
begin;

create temp table ren (old text, new text) on commit drop;
insert into ren values
    ('враги → возлюбленные', 'Enemies to lovers'),
    ('друзья → возлюбленные', 'Friends to lovers'),
    ('медленное сближение', 'Slow burn'),
    ('фальшивые отношения', 'Fake dating'),
    ('второй шанс', 'Second chance'),
    ('найденная семья', 'обретённая семья'),
    ('магическая система', 'магия');

-- новые названия — тем, у кого есть старые
insert into liked_tags (user_id, name)
select t.user_id, r.new from liked_tags t join ren r on r.old = t.name
on conflict (user_id, name) do nothing;

-- отметки у книг — на новые названия
insert into library_liked_tags (user_id, book_id, tag_id)
select x.user_id, x.book_id, n.id
from library_liked_tags x
join liked_tags t on t.id = x.tag_id
join ren r on r.old = t.name
join liked_tags n on n.user_id = t.user_id and n.name = r.new
on conflict do nothing;

-- старые названия больше не нужны (их отметки уже перенесены)
delete from liked_tags t using ren r where t.name = r.old;

commit;
