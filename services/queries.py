"""Чтение данных для страниц. Только SELECT: всё, что меняет базу, — в library.py.
Каждая функция получает user_id: библиотека, оценки и прочтения у каждого свои."""
from datetime import date

from db import fetch_all, fetch_one

# С этой даты сроки чтения в «reads» настоящие (до неё — перенос из Notion «для галочки»): от неё — «обычный темп»
TEMPO_SINCE = date(2026, 9, 1)

STATUS_NAMES = {
    "want_to_read": "Хочу прочитать",
    "reading": "Читаю",
    "finished": "Прочитано",
    "paused": "На паузе",
    "dnf": "Брошено",
    "skipped": "Пропускаю",
}
SERIES_STATUS_NAMES = {
    "in_progress": "В процессе",
    "to_read": "Хочу прочитать",
    "done": "Прочитано",
    "abandoned": "Бросила",
}
WORK_STATUS_NAMES = {
    "in_progress": "В процессе",
    "finished": "Завершён",
    "frozen": "Заморожен",
}

# Общая часть: книга + авторы + её статус у тебя.
# В запросе должен быть join library l ... and l.user_id = %(u)s
BOOK_FIELDS = """
    b.id, b.kind, b.title, b.title_ru, b.cover_url, b.pages,
    l.status, l.rating, l.is_favorite, coalesce(l.is_next, false) as is_next,
    (select string_agg(a.name || case when ba.role = 'translator' then ' (перевод)' else '' end,
                       ', ' order by ba.role, a.name)
       from book_authors ba join authors a on a.id = ba.author_id
      where ba.book_id = b.id) as authors
"""


# ------------------------------------------------------------------ главная

def home(user_id: str) -> dict:
    u = {"u": user_id}
    counts = {r["status"]: r["n"] for r in fetch_all(
        "select status, count(*) as n from library where user_id = %(u)s group by status", u)}
    reading = fetch_all(f"""
        select {BOOK_FIELDS},
               (select json_build_object('name', s.name, 'pos', trim_scale(o.sort_position),
                                         'total', (select count(*) from series_books x where x.series_id = s.id))
                  from series_books_ordered o join series s on s.id = o.series_id
                 where o.user_id = %(u)s and o.book_id = b.id
                 order by s.name limit 1) as series,
               -- начало текущего прочтения: «N-й день» на главной
               (select max(r.started_at) from reads r
                 where r.user_id = %(u)s and r.book_id = b.id and r.finished_at is null) as started_at
        from library l join books b on b.id = l.book_id
        where l.user_id = %(u)s and l.status = 'reading'
        order by b.title""", u)
    # Цифры для доски: прочтения с датой окончания (перечитывания тоже считаются)
    board = fetch_one("""
        select count(*) filter (where r.finished_at >= date_trunc('year', current_date)) as year_reads,
               count(*) filter (where r.finished_at >= date_trunc('month', current_date)) as month_reads,
               count(*) filter (where r.finished_at >= date_trunc('year', current_date)
                                  and b.kind = 'fanfic') as year_fanfics,
               coalesce(sum(b.pages) filter (where r.finished_at >= date_trunc('year', current_date)), 0) as year_pages,
               coalesce(sum(b.pages) filter (where r.finished_at >= date_trunc('month', current_date)), 0) as month_pages,
               (select count(*) from series_progress
                 where user_id = %(u)s and status = 'done') as series_done
        from reads r join books b on b.id = r.book_id
        where r.user_id = %(u)s and r.finished_at is not null""", u)
    # Лучший месяц этого года (номер 1–12) и сколько в нём прочитано
    board["best_month"] = fetch_one("""
        select extract(month from finished_at)::int as month, count(*) as n
        from reads
        where user_id = %(u)s and finished_at >= date_trunc('year', current_date)
        group by 1 order by n desc, month desc limit 1""", u)
    series = fetch_all("""
        select sp.id, sp.name, sp.name_ru, sp.total_books, sp.finished_books, sp.is_reading,
               (select string_agg(a.name, ', ' order by a.name) from (
                  select distinct a.name from series_books sb
                  join book_authors ba on ba.book_id = sb.book_id and ba.role = 'author'
                  join authors a on a.id = ba.author_id
                  where sb.series_id = sp.id) a) as authors,
               -- основные книги по порядку: обложки в карточке серии
               (select json_agg(json_build_object('id', b.id, 'title', coalesce(b.title_ru, b.title),
                                                  'cover_url', b.cover_url, 'status', o.status)
                                order by o.sort_position nulls last)
                  from series_books_ordered o join books b on b.id = o.book_id
                 where o.user_id = %(u)s and o.series_id = sp.id and o.is_main
                   and o.status is distinct from 'skipped') as books
        from series_progress sp
        where sp.user_id = %(u)s and sp.status = 'in_progress'
        order by sp.is_reading desc, sp.finished_books::float / greatest(sp.total_books, 1) desc, sp.name""", u)
    # Новый вид: сколько дней ушло на прочитанные книги (есть обе даты) — «обычный темп» и «дней на книгу».
    # Только с TEMPO_SINCE: раньше даты ставились «для галочки» (начало = конец), и темп выходил «за 1 день»
    tempo = fetch_all("""
        select b.pages, (r.finished_at - r.started_at) + 1 as days
        from reads r join books b on b.id = r.book_id
        where r.user_id = %(u)s and r.started_at is not null and r.finished_at >= r.started_at
          and r.finished_at >= %(since)s""", {**u, "since": TEMPO_SINCE})
    board["avg_rating"] = (fetch_one("""
        select round(avg(rating), 1) as v from library where user_id = %(u)s and rating is not null""", u) or {}).get("v")
    return {"counts": counts, "reading": reading, "board": board, "series": series, "shelf": shelf(user_id),
            "tempo": tempo}


def shelf(user_id: str) -> dict:
    """Полка главной: только книги — любимые, читаю, следующие (отметка «Следующая»).
    Ключ третьей полки в shelf_order — 'want' (так она называлась раньше).
    Порядок — свой (shelf_order), кого не двигала — по названию в конце."""
    u = {"u": user_id}
    rows = fetch_all(f"""
        select {BOOK_FIELDS}
        from library l join books b on b.id = l.book_id
        where l.user_id = %(u)s and (l.is_favorite or l.is_next or l.status = 'reading')
        order by coalesce(b.title_ru, b.title)""", u)
    pos = {(r["shelf"], r["item"]): r["pos"] for r in fetch_all(
        "select shelf, item, pos from shelf_order where user_id = %(u)s", u)}
    for b in rows:
        b["key"] = f"b{b['id']}"
    shelves = {"fav": [b for b in rows if b["is_favorite"]],
               "reading": [b for b in rows if b["status"] == "reading"],
               "want": [b for b in rows if b["is_next"] and b["status"] == "want_to_read"]}
    for name, items in shelves.items():
        items.sort(key=lambda x: pos.get((name, x["key"]), 10**6))  # sort устойчивый: внутри — по названию
    return shelves


def advice_data(user_id: str) -> list[dict]:
    """Для советов привидения (services/advice.py): вся библиотека с метками и отмеченным в отзывах («что понравилось»)."""
    return fetch_all(f"""
        select {BOOK_FIELDS}, b.hardcover_tags, b.ficbook_meta, b.fandoms, b.pairings,
               (select array_agg(t.name) from library_liked_tags x join liked_tags t on t.id = x.tag_id
                 where x.user_id = %(u)s and x.book_id = b.id) as tropes
        from library l join books b on b.id = l.book_id
        where l.user_id = %(u)s
        order by b.id""", {"u": user_id})


# ------------------------------------------------------------------ статистика

def stats(user_id: str) -> list[dict]:
    """Прочитанное: одна строка на прочтение (перечитывания — отдельно).
    Книга «Прочитано» без даты окончания — одна строка с finished_at = null:
    она попадает только в статистику «за всё время»."""
    return fetch_all("""
        select r.finished_at, r.started_at, b.kind, b.id, coalesce(b.title_ru, b.title) as title, b.cover_url,
               coalesce(b.pages, 0) as pages, l.rating, g.name as genre, b.hardcover_tags, b.ficbook_meta,
               (select string_agg(a.name, ', ' order by a.name)
                  from book_authors ba join authors a on a.id = ba.author_id
                 where ba.book_id = b.id and ba.role = 'author') as authors
        from library l
        join books b on b.id = l.book_id
        left join reads r on r.user_id = l.user_id and r.book_id = l.book_id
                         and r.finished_at is not null
        left join my_genres g on g.id = l.my_genre_id
        where l.user_id = %(u)s and (l.status = 'finished' or r.finished_at is not null)
        order by r.finished_at nulls first""", {"u": user_id})


def open_reads(user_id: str) -> list[dict]:
    """Начатые и не дочитанные прочтения — для календаря месяца. У брошенных и отложенных книг
    день, когда чтение остановилось, неизвестен: status нужен, чтобы не тянуть их до сегодня."""
    return fetch_all("""
        select r.started_at, b.id, coalesce(b.title_ru, b.title) as title, b.cover_url, l.status
        from reads r
        join library l on l.user_id = r.user_id and l.book_id = r.book_id
        join books b on b.id = r.book_id
        where r.user_id = %(u)s and r.finished_at is null and r.started_at is not null
        order by r.started_at""", {"u": user_id})


def achievements_data(user_id: str) -> dict:
    """Для достижений нового вида: все прочтения (даты, страницы, книга/фанфик) и счётчики."""
    u = {"u": user_id}
    reads = fetch_all("""
        select r.started_at, r.finished_at, coalesce(b.pages, 0) as pages, b.kind
        from reads r join books b on b.id = r.book_id
        where r.user_id = %(u)s""", u)
    extra = fetch_one("""
        select (select count(*) from library where user_id = %(u)s and rating = 5) as fives,
               (select count(*) from library where user_id = %(u)s and status = 'finished') as finished,
               (select count(*) from series_progress where user_id = %(u)s and status = 'done') as series_done,
               (select count(*) from reviews where user_id = %(u)s) as reviews""", u)
    return {"reads": reads, **extra}


# ------------------------------------------------------------------ серии

def series_list(user_id: str) -> list[dict]:
    """Только серии, где у тебя есть хотя бы одна книга."""
    u = {"u": user_id}
    rows = fetch_all("""
        select sp.*, coalesce((select us.is_favorite from user_series us
                                where us.user_id = sp.user_id and us.series_id = sp.id), false) as is_favorite,
               (select string_agg(distinct a.name, ', ')
                  from series_books sb
                  join book_authors ba on ba.book_id = sb.book_id
                  join authors a on a.id = ba.author_id
                 where sb.series_id = sp.id) as authors
        from series_progress sp
        where sp.user_id = %(u)s and sp.my_books > 0
        order by sp.name""", u)
    covers = fetch_all("""
        select o.series_id, b.id, b.title, b.title_ru, b.cover_url, o.status
        from series_books_ordered o join books b on b.id = o.book_id
        where o.user_id = %(u)s
        order by o.series_id, o.sort_position nulls last, b.title""", u)
    by_series: dict[int, list] = {}
    for c in covers:
        by_series.setdefault(c["series_id"], []).append(c)
    for r in rows:
        r["books"] = by_series.get(r["id"], [])
    return rows


def series_detail(user_id: str, series_id: int) -> dict | None:
    p = {"u": user_id, "s": series_id}
    s = fetch_one("""
        select s.id, s.name, s.name_ru, s.description, s.ficbook_id, s.hardcover_id, s.is_completed,
               coalesce(us.is_abandoned, false) as is_abandoned,
               coalesce(us.use_my_order, false) as use_my_order,
               coalesce(us.is_favorite, false) as is_favorite,
               sp.total_books, sp.finished_books, sp.skipped_books, sp.extra_books,
               sp.status as progress_status
        from series s
        join series_progress sp on sp.id = s.id and sp.user_id = %(u)s
        left join user_series us on us.series_id = s.id and us.user_id = %(u)s
        where s.id = %(s)s""", p)
    if not s:
        return None
    s["books"] = fetch_all(f"""
        select {BOOK_FIELDS}, o.official_position, o.my_position, o.sort_position, o.is_main,
               (select max(r.finished_at) from reads r
                 where r.book_id = b.id and r.user_id = %(u)s) as finished_at
        from series_books_ordered o
        join books b on b.id = o.book_id
        left join library l on l.book_id = b.id and l.user_id = %(u)s
        where o.user_id = %(u)s and o.series_id = %(s)s
        order by o.sort_position nulls last, b.title""", p)
    s["authors"] = sorted({a for b in s["books"] if b["authors"] for a in b["authors"].split(", ")})
    # Основные (номер 1, 2, 3 или без номера) и дополнительные (1.5 — повести, рассказы);
    # любую книгу можно перенести в другой блок сама (user_series_books.is_extra)
    s["extras"] = [b for b in s["books"] if not b["is_main"]]
    s["books"] = [b for b in s["books"] if b["is_main"]]
    s["pages"] = sum(b["pages"] or 0 for b in s["books"])
    return s


# ------------------------------------------------------------------ книги

# Первая серия книги «Название · номер» — плашка на обложке в списках
FIRST_SERIES = """
    (select s.name || coalesce(' · ' || trim_scale(o.sort_position)::text, '')
       from series_books_ordered o join series s on s.id = o.series_id
      where o.user_id = %(u)s and o.book_id = b.id
      order by s.name limit 1) as series
"""

# Описания для вида «Лента»: аннотация и своё «Подробнее»
LIST_DESC = "coalesce(b.description_ru, b.description) as annot, l.my_description"

# Сначала недавно добавленные. Дата — library.added_at (миграция 015); через to_jsonb, чтобы без миграции
# запрос не падал. У добавленных раньше даты нет — они ниже, по номеру записи (больше — новее)
NEW_FIRST = "(to_jsonb(l)->>'added_at')::timestamptz desc nulls last, b.id desc"


def books(user_id: str) -> list[dict]:
    """Книги (не фанфики) в твоей библиотеке: с первой серией и последним прочтением; недавно добавленные сверху."""
    return fetch_all(f"""
        select {BOOK_FIELDS}, {FIRST_SERIES}, {LIST_DESC},
               (select max(r.finished_at) from reads r
                 where r.book_id = b.id and r.user_id = %(u)s) as finished_at
        from library l join books b on b.id = l.book_id
        where l.user_id = %(u)s and b.kind = 'book'
        order by {NEW_FIRST}""", {"u": user_id})


# ------------------------------------------------------------------ фанфики

def fanfics(user_id: str) -> list[dict]:
    """Фанфики в твоей библиотеке: недавно добавленные сверху."""
    return fetch_all(f"""
        select {BOOK_FIELDS}, b.work_status, {FIRST_SERIES}, {LIST_DESC},
               (select max(r.finished_at) from reads r
                 where r.book_id = b.id and r.user_id = %(u)s) as finished_at
        from library l join books b on b.id = l.book_id
        where l.user_id = %(u)s and b.kind = 'fanfic'
        order by {NEW_FIRST}""", {"u": user_id})


MINI_PAGES = 200  # «миник» — фанфик до 200 страниц включительно


def minis(user_id: str) -> list[dict]:
    """Подборка «МИНИ» собирается сама, в базе не хранится: короткие фанфики, сначала самые короткие.
    Без числа страниц — не попадают."""
    return sorted((b for b in fanfics(user_id) if 0 < (b["pages"] or 0) <= MINI_PAGES), key=lambda b: b["pages"])


# ------------------------------------------------------------------ книга

def book_detail(user_id: str, book_id: int) -> dict | None:
    p = {"u": user_id, "b": book_id}
    b = fetch_one(f"""
        select {BOOK_FIELDS}, b.description, b.description_ru, b.release_date,
               b.source_url, b.hardcover_id, b.hardcover_slug, b.hardcover_tags,
               b.fandoms, b.work_status, b.words, b.parts, b.ficbook_meta,
               l.book_id is not null as in_library, l.notes, l.my_description, l.file_url,
               (select g.name from my_genres g where g.id = l.my_genre_id) as my_genre
        from books b left join library l on l.book_id = b.id and l.user_id = %(u)s
        where b.id = %(b)s""", p)
    if not b:
        return None
    b["series"] = fetch_all("""
        select s.id, s.name, s.name_ru, o.sort_position,
               (select count(*) from series_books x where x.series_id = s.id) as books_count
        from series_books_ordered o join series s on s.id = o.series_id
        where o.user_id = %(u)s and o.book_id = %(b)s""", p)
    b["reads"] = fetch_all("""
        select id, started_at, finished_at from reads
        where user_id = %(u)s and book_id = %(b)s
        order by coalesce(finished_at, started_at) desc nulls first""", p)
    # Отзыв после прочтения и тропы, которые понравились (миграция 012)
    b["review"] = fetch_one("""select summary, is_spoiler, moods, pace, driven, liked, reread
                               from reviews where user_id = %(u)s and book_id = %(b)s""", p)
    b["tropes"] = [r["name"] for r in fetch_all("""
        select t.name from library_liked_tags x join liked_tags t on t.id = x.tag_id
        where x.user_id = %(u)s and x.book_id = %(b)s order by t.name""", p)]
    return b


def tropes(user_id: str) -> list[str]:
    """Свои тропы — сначала те, что отмечены чаще (для выбора в отзыве)."""
    return [r["name"] for r in fetch_all("""
        select t.name from liked_tags t left join library_liked_tags x on x.tag_id = t.id
        where t.user_id = %s group by t.id, t.name order by count(x.book_id) desc, t.name""", (user_id,))]


def find_books(user_id: str, q: str) -> list[dict]:
    """Книги каталога по куску названия (оригинал или русское) или автора — для мастерской epub.
    Сначала те, что в твоей библиотеке."""
    return fetch_all(f"""
        select {BOOK_FIELDS}, {FIRST_SERIES}, l.book_id is not null as in_library
        from books b left join library l on l.book_id = b.id and l.user_id = %(u)s
        where b.title ilike %(q)s or b.title_ru ilike %(q)s
           or exists (select 1 from book_authors ba join authors a on a.id = ba.author_id
                      where ba.book_id = b.id and a.name ilike %(q)s)
        order by (l.book_id is null), coalesce(b.title_ru, b.title)
        limit 8""", {"u": user_id, "q": "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"})


def series_names() -> list[str]:
    """Названия всех серий — подсказка в поле «Серия» в настройках книги."""
    return [r["n"] for r in fetch_all("select distinct coalesce(name_ru, name) as n from series order by 1")]


# ------------------------------------------------------------------ подборки

def collections(user_id: str) -> list[dict]:
    """Подборки для страницы «Подборки»: сколько книг и до трёх последних обложек; сверху — куда добавляла недавно."""
    return fetch_all("""
        select c.id, c.name, c.color, count(cb.book_id)::int as n,
               coalesce((select json_agg(x) from (
                   select b.id, b.title, b.title_ru, b.cover_url from collection_books cb2 join books b on b.id = cb2.book_id
                    where cb2.collection_id = c.id order by cb2.added_at desc limit 3) x), '[]') as covers
        from collections c left join collection_books cb on cb.collection_id = c.id
        where c.user_id = %(u)s
        group by c.id
        order by greatest(c.created_at, max(cb.added_at)) desc""", {"u": user_id})


def book_collections(user_id: str, book_id: int) -> list[dict]:
    """Все подборки с отметкой, есть ли в них эта книга. Первая — куда добавляла последней (для кнопки «В подборку»)."""
    return fetch_all("""
        select c.id, c.name, c.color,
               exists (select 1 from collection_books x where x.collection_id = c.id and x.book_id = %(b)s) as has
        from collections c left join collection_books cb on cb.collection_id = c.id
        where c.user_id = %(u)s
        group by c.id
        order by greatest(c.created_at, max(cb.added_at)) desc""", {"u": user_id, "b": book_id})


def collection(user_id: str, collection_id: int) -> dict | None:
    return fetch_one("select id, name, color from collections where id = %s and user_id = %s", (collection_id, user_id))


def collection_books(user_id: str, collection_id: int) -> list[dict]:
    """Книги и фанфики подборки — в том же виде, что списки «Книги»/«Фанфики»; новые сверху."""
    return fetch_all(f"""
        select {BOOK_FIELDS}, b.work_status, {FIRST_SERIES}, {LIST_DESC},
               (select max(r.finished_at) from reads r
                 where r.book_id = b.id and r.user_id = %(u)s) as finished_at
        from collection_books cb
        join library l on l.user_id = cb.user_id and l.book_id = cb.book_id
        join books b on b.id = cb.book_id
        where cb.collection_id = %(c)s and cb.user_id = %(u)s
        order by cb.added_at desc""", {"u": user_id, "c": collection_id})
