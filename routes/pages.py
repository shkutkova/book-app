"""Страницы приложения. Здесь только «какой адрес что показывает»:
данные берутся из services/queries.py, изменения — через services/library.py."""
import asyncio
import hashlib
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.parse import quote, unquote, urlencode

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.templating import Jinja2Templates
from markupsafe import Markup, escape
from starlette.concurrency import run_in_threadpool

from services import advice, auth, catalog, ai, covers, epub, ficbook, genres, hardcover_api, kindle, library, queries
from services.users import current_user_id

router = APIRouter()
templates = Jinja2Templates(directory=str(Path(__file__).parent.parent / "templates"))
BOOKMARKLET = Path(__file__).parent.parent / "static" / "ficbook_bookmarklet.js"

MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля",
              "августа", "сентября", "октября", "ноября", "декабря"]


def ru_date(d: date | None) -> str:
    if not d:
        return ""
    text = f"{d.day} {MONTHS_GEN[d.month - 1]}"
    return text if d.year == date.today().year else f"{text} {d.year}"


def stars(rating) -> str:
    if rating is None:
        return ""
    full = int(rating)
    return "★" * full + ("½" if rating - full else "")


def position(p) -> str:
    """1.00 -> «1», 0.50 -> «0.5»"""
    return "" if p is None else f"{float(p):g}"


def simple_md(text: str | None) -> Markup:
    """Описание из Notion или от ИИ: **жирный**, [ссылки](https://...) и строки «- пункт» («• », «* ») -> HTML.
    Строка целиком **жирным** — подзаголовок <h4>, пункт «- **Заголовок:** текст» — <li class="pro">.
    Остальное — как текст (всё экранируется, поэтому HTML внутри описания не выполнится)."""
    out, items = [], []
    for line in (text or "").splitlines():
        html = str(escape(line.strip()))
        html = re.sub(r"\[(.+?)\]\((https?://[^)\s]+)\)",
                      r'<a href="\2" target="_blank" rel="noopener">\1</a>', html)
        html = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", html)
        html = html.replace("\\[", "[").replace("\\]", "]")
        if line.strip()[:2] in ("- ", "• ", "* "):
            # «- **Плюс:** пояснение» — пункт с заголовком (на странице книги — «плюсы»)
            m = re.match(r"<b>(.+?)</b>\s*(.*)", html[2:])
            items.append(f'<li class="pro"><b>{m[1]}</b> {m[2]}</li>' if m else f"<li>{html[2:]}</li>")
            continue
        if items:
            out.append("<ul>" + "".join(items) + "</ul>")
            items = []
        if re.fullmatch(r"<b>[^<]+</b>", html):
            out.append(f"<h4>{html[3:-4]}</h4>")  # строка целиком жирным — подзаголовок («Почему это стоит прочитать?»)
        elif html:
            out.append(f"<p>{html}</p>")
    if items:
        out.append("<ul>" + "".join(items) + "</ul>")
    return Markup("".join(out))


NOTE_LINK = re.compile(r"\[[^\]]+\]\(https?://[^)\s]+\)|(?:https?://|(?<![\w.@/-])(?:www\.|t\.me/))[^\s<>]+", re.I)


def notes_md(text: str | None) -> Markup:
    """«Мои заметки»: как simple_md, но ссылки — кнопочками. Голая ссылка — «ТЫК», [своё слово](https://...) — своё слово."""
    def button(m):
        url = m[0]
        if url.startswith("["):
            return url
        tail = re.search(r"[.,;:!?»\"')]*$", url)[0]  # знаки после ссылки — не её часть
        if tail.startswith(")") and "(" in url:
            tail = tail[1:]  # скобка из самого адреса: …/Дюна_(роман)
        url = url[:len(url) - len(tail)]
        href = url if re.match(r"https?://", url, re.I) else "https://" + url
        for a, b in (("(", "%28"), (")", "%29"), ("*", "%2A"), ("[", "%5B"), ("]", "%5D")):
            href = href.replace(a, b)
        return f"[ТЫК]({re.sub('^https?', lambda s: s[0].lower(), href, flags=re.I)}){tail}"
    html = str(simple_md(NOTE_LINK.sub(button, text or "")))
    # при наведении видно, куда ведёт
    return Markup(re.sub(r'<a href="(https?://(?:www\.)?([^/"?#]+)[^"]*)"', r'<a class="note-go" title="\2" href="\1"', html))


def spoilers(text: str | None) -> Markup:
    """Отзыв: абзацы, а ||кусок|| — спойлер, размыт до нажатия (как в Discord). Всё остальное экранируется"""
    out = []
    for par in (text or "").splitlines():
        html = str(escape(par.strip()))
        html = re.sub(r"\|\|(.+?)\|\|", r'<span class="spoil" tabindex="0" role="button" aria-label="Спойлер: показать">\1</span>', html)
        if html:
            out.append(f"<p>{html}</p>")
    return Markup("".join(out))


templates.env.filters.update(ru_date=ru_date, stars=stars, position=position, md=simple_md, notes_md=notes_md, spoilers=spoilers, unquote=unquote)
templates.env.globals.update(ai=ai)  # «Спросить Google ИИ» / «Написать с ИИ» на странице книги
templates.env.globals.update(file_links=library.file_links)  # кнопка «Скачать» своего файла книги
templates.env.globals.update(KINDLE_ON=kindle.enabled)  # кнопка «Отправить на Kindle» в мастерской
templates.env.globals.update(LOGIN_ON=auth.password, STATUS=queries.STATUS_NAMES, SERIES_STATUS=queries.SERIES_STATUS_NAMES,
                             WORK_STATUS=queries.WORK_STATUS_NAMES,
                             # ?v=<хеш> у стилей и скриптов: после выкладки браузер берёт новые файлы, а не из кэша
                             CSS_V=hashlib.md5(b"".join((Path(__file__).parent.parent / "static" / f).read_bytes()
                                                        for f in ("style.css", "filters.js", "desc.js", "views.js",
                                                                  "workshop.js", "cover_text.js", "motion.js", "glow.js", "fx.js", "look.css", "look.js", "sky.js", "tint.js",
                                                                  "v2.css", "v2.js", "stats.js"))).hexdigest()[:8])


# Второй вид сайта (редизайн, ноябрь 2026): включается переключателем, запоминается в куке look=v2.
# Старый вид не меняется; новый — templates/home_v2.html + static/v2.css, v2.js поверх общих шаблонов
def is_v2(request: Request) -> bool:
    return request.cookies.get("look") == "v2"


templates.env.globals.update(is_v2=is_v2)


def back(url: str, error: str | None = None) -> RedirectResponse:
    """После сохранения возвращаемся на страницу (303 — чтобы F5 не отправил форму повторно).
    Ошибка — не в адресе, а в куке flash на минуту: base.html покажет её один раз и сотрёт"""
    resp = RedirectResponse(url, status_code=303)
    if error:
        resp.set_cookie("flash", quote(error), max_age=60, path="/", samesite="lax")
    return resp


# ------------------------------------------------------------------ вход

@router.get("/login", response_class=HTMLResponse)
def login_page(request: Request, next: str = "/", error: str | None = None):
    if not auth.password():
        return RedirectResponse("/", status_code=303)
    return templates.TemplateResponse(request, "login.html", {"next": auth.safe_next(next), "error": error})


@router.post("/login")
async def login(request: Request):
    form = dict(await request.form())
    target = auth.safe_next(form.get("next"))
    if not auth.check_password(form.get("password")):
        await asyncio.sleep(1)  # чтобы пароль нельзя было быстро перебирать
        return RedirectResponse("/login?" + urlencode({"next": target, "error": "Неверный пароль"}),
                                status_code=303)
    response = RedirectResponse(target, status_code=303)
    # secure — только по https (на хостинге); локально по http cookie тоже должна работать
    https = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.set_cookie(auth.COOKIE, auth.new_cookie(), max_age=auth.MAX_AGE,
                        httponly=True, samesite="lax", secure=https)
    return response


@router.get("/privacy", response_class=HTMLResponse)
def privacy(request: Request):
    """О приложении и конфиденциальность — открыто без входа: ссылка на экране согласия Google (Gmail для Kindle)."""
    return templates.TemplateResponse(request, "privacy.html", {})


@router.post("/logout")
def logout():
    response = RedirectResponse("/login", status_code=303)
    response.delete_cookie(auth.COOKIE)
    return response


# ------------------------------------------------------------------ главная

@router.get("/cover-tone")
def cover_tone(u: str = ""):
    """Цвет обложки для фона нового вида: {"rgb": [r, g, b]} или {"rgb": null}."""
    return {"rgb": covers.tone(u)}


@router.get("/look")
def look(request: Request, to: str = "old", next: str = "/"):
    """Переключить вид сайта: to=v2 — новый, иначе старый. Возвращаемся на ту же страницу."""
    resp = RedirectResponse(auth.safe_next(next), status_code=303)
    if to == "v2":
        resp.set_cookie("look", "v2", max_age=365 * 86400, path="/", samesite="lax")
    else:
        resp.delete_cookie("look", path="/")
    return resp


def usual_days(pages: int | None, tempo: list[dict]) -> int | None:
    """Сколько дней обычно уходит на книгу такой толщины: медиана по прочитанным ±35% страниц
    (меньше трёх таких — по всем: медиана «дней на страницу» × страницы). Данных нет — None."""
    rows = [r for r in tempo if r["days"] and r["pages"]]
    if not rows or not pages:
        return None
    near = sorted(r["days"] for r in rows if abs(r["pages"] - pages) <= pages * 0.35)
    if len(near) >= 3:
        return max(1, near[len(near) // 2])
    per = sorted(r["days"] / r["pages"] for r in rows)
    return max(1, round(per[len(per) // 2] * pages))


LEVELS = [(0, "Ученица"), (50, "Мечтательница"), (150, "Хранительница"), (300, "Архивариус"), (500, "Легенда библиотеки")]
templates.env.globals.update(LEVELS=LEVELS)  # подсказка «?» у достижений


def achievements(d: dict) -> dict:
    """Достижения нового вида — по настоящим прочтениям. Значок hex{i}.webp — по порядку.
    Уровень — по числу прочитанных книг (LEVELS), кольцо — сколько пройдено до следующего."""
    today = date.today()
    fin = [r for r in d["reads"] if r["finished_at"]]
    months = {}
    for r in fin:
        k = (r["finished_at"].year, r["finished_at"].month)
        months[k] = months.get(k, 0) + 1
    best = max(months.values(), default=0)
    fanfics = sum(1 for r in fin if r["kind"] == "fanfic")
    big = max((r["pages"] for r in fin), default=0)
    # самая длинная череда дней подряд, когда была начатая и не дочитанная (или дочитанная в этот день) книга
    days = set()
    for r in d["reads"]:
        a, b = r["started_at"] or r["finished_at"], r["finished_at"] or (today if r["started_at"] else None)
        if a and b and 0 <= (b - a).days <= 400:
            days.update(a.toordinal() + i for i in range((b - a).days + 1))
    # «Дни с книгой» — последние 18 недель (столбец — неделя Пн–Вс): 0 — без книги, 1–3 — сколько книг в процессе, 4 — день, когда дочитала
    load, done_days = {}, {r["finished_at"].toordinal() for r in fin}
    for r in d["reads"]:
        a, b = r["started_at"] or r["finished_at"], r["finished_at"] or (today if r["started_at"] else None)
        if a and b and 0 <= (b - a).days <= 400:
            for i in range((b - a).days + 1):
                load[a.toordinal() + i] = load.get(a.toordinal() + i, 0) + 1
    mon = today.toordinal() - today.weekday() - 17 * 7
    cal = [[{"d": date.fromordinal(mon + w * 7 + r),
             "l": -1 if mon + w * 7 + r > today.toordinal() else 4 if mon + w * 7 + r in done_days else min(load.get(mon + w * 7 + r, 0), 3)}
            for w in range(18)] for r in range(7)]
    MN = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]
    heads, last = [], None
    for w in range(18):
        dd = date.fromordinal(mon + w * 7)
        heads.append(MN[dd.month - 1] if dd.month != last and (w > 0 or dd.day <= 14) else "")
        last = dd.month
    cal_days = sum(1 for row in cal for c in row if c["l"] > 0)
    streak = run = 0
    for x in sorted(days):
        run = run + 1 if x - 1 in days else 1
        streak = max(streak, run)
    items = [("Книжный марафон", "10 книг за месяц", best, 10),
             ("Звезда сезона", "50 оценок «5»", d["fives"], 50),
             ("Толстый том", "книга от 1000 страниц", big, 1000),
             ("Королева серий", "5 серий целиком", d["series_done"], 5),
             ("Рекорд месяца", "20 книг за месяц", best, 20),
             ("Рецензент", "10 отзывов", d["reviews"], 10),
             ("Зельевар", "50 фанфиков", fanfics, 50),
             ("Кошачья компания", "30 дней подряд с книгой", streak, 30)]
    badges = [{"i": i, "name": n, "rule": rule, "done": have >= need, "have": min(have, need), "need": need}
              for i, (n, rule, have, need) in enumerate(items)]
    n = d["finished"] or 0
    cur = max(i for i, (t, _) in enumerate(LEVELS) if n >= t)
    nxt = LEVELS[cur + 1] if cur + 1 < len(LEVELS) else None
    pct = 100 if not nxt else round((n - LEVELS[cur][0]) / (nxt[0] - LEVELS[cur][0]) * 100)
    return {"badges": badges, "done": sum(b["done"] for b in badges), "level": LEVELS[cur][1], "pct": pct,
            "books": n, "next": nxt, "cal": cal, "cal_heads": heads, "cal_days": cal_days}


@router.get("/", response_class=HTMLResponse)
def home(request: Request):
    data = queries.home(current_user_id())
    today, tempo = date.today(), data.get("tempo") or []
    for b in data["reading"]:  # счётчик «N-й день» — в обоих видах
        b["day"] = (today - b["started_at"]).days + 1 if b.get("started_at") else None
        b["usual"] = usual_days(b.get("pages"), tempo)
    if is_v2(request):
        days = sorted(r["days"] for r in tempo if r["days"])
        data["board"]["days_per_book"] = days[len(days) // 2] if days else None
        data["ach"] = achievements(queries.achievements_data(current_user_id()))
        return templates.TemplateResponse(request, "home_v2.html", {**data, "year": today.year})
    return templates.TemplateResponse(request, "home.html", {**data, "year": today.year})


@router.get("/advice")
def ghost_advice():
    """Советы привидения-помощника. Зовёт look.js по нажатию, не при загрузке страницы."""
    return {"items": advice.tips(queries.advice_data(current_user_id()))}


@router.post("/shelf/order")
async def shelf_order(request: Request):
    """Корешок перетащили — сохраняем порядок полки. Ответ без редиректа: страница не перезагружается."""
    data = await request.json()
    try:
        library.save_shelf_order(current_user_id(), data.get("shelf"), data.get("items") or [])
    except library.ValidationError as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


# ------------------------------------------------------------------ статистика

@router.get("/stats", response_class=HTMLResponse)
def stats(request: Request):
    # Короткие ключи: данные целиком уходят в страницу, графики считаются в браузере
    reads = [{"d": r["finished_at"].isoformat() if r["finished_at"] else None, "id": r["id"],
              "t": r["title"], "c": r["cover_url"], "p": r["pages"],
              "r": float(r["rating"]) if r["rating"] is not None else None,
              "g": genres.genre_of(r["kind"], r["genre"], r["hardcover_tags"], r["ficbook_meta"]), "a": r["authors"],
              "s": r["started_at"].isoformat() if r.get("started_at") else None, "k": r.get("kind")}
             for r in queries.stats(current_user_id())]
    # для календаря месяца: начатое и не дочитанное; now — читаю сейчас (тянется до сегодня)
    opened = [{"id": r["id"], "t": r["title"], "c": r["cover_url"], "s": r["started_at"].isoformat(),
               "now": r["status"] == "reading"} for r in queries.open_reads(current_user_id())]
    # новый вид — плитки, «Дни с книгой», достижения; в старом из ach нужен только календарь «Дни с книгой»
    return templates.TemplateResponse(request, "stats_v2.html" if is_v2(request) else "stats.html", {
        "reads_json": json.dumps(reads, ensure_ascii=False).replace("</", "<\\/"),
        "open_json": json.dumps(opened, ensure_ascii=False).replace("</", "<\\/"),
        "year": date.today().year, "ach": achievements(queries.achievements_data(current_user_id()))})


# ------------------------------------------------------------------ серии

@router.get("/series", response_class=HTMLResponse)
def series_list(request: Request):
    # «В процессе» — в конце: то, что читаешь, и так на главной
    groups = {key: [] for key in ("to_read", "done", "abandoned", "in_progress")}
    for s in queries.series_list(current_user_id()):
        groups[s["status"]].append(s)
    return templates.TemplateResponse(request, "series_list.html", {"groups": groups})


@router.get("/series/{series_id}", response_class=HTMLResponse)
def series_page(request: Request, series_id: int, error: str | None = None, edit: bool = False):
    s = queries.series_detail(current_user_id(), series_id)
    if not s:
        raise HTTPException(404, "Серия не найдена")
    return templates.TemplateResponse(request, "series.html", {"s": s, "error": error, "edit": edit})


@router.post("/series/{series_id}")
async def series_save(request: Request, series_id: int):
    form = dict(await request.form())
    try:
        library.save_series(current_user_id(), series_id, form)
    except library.ValidationError as e:
        return back(f"/series/{series_id}", str(e))
    return back(f"/series/{series_id}")


# ------------------------------------------------------------------ книга

@router.post("/series/{series_id}/favorite")
async def series_favorite(request: Request, series_id: int):
    form = dict(await request.form())
    library.set_series_favorite(current_user_id(), series_id, bool(form.get("is_favorite")))
    return back(f"/series/{series_id}")


@router.post("/series/{series_id}/extra/{book_id}")
async def series_extra(request: Request, series_id: int, book_id: int):
    """Перенести книгу в «Дополнительно» или обратно в основные (кнопка в режиме «Изменить серию»)."""
    form = dict(await request.form())
    try:
        library.set_series_extra(current_user_id(), series_id, book_id, form.get("extra") == "1")
    except library.ValidationError as e:
        return back(f"/series/{series_id}", str(e))
    return RedirectResponse(f"/series/{series_id}?edit=1", status_code=303)


@router.post("/series/{series_id}/remove/{book_id}")
async def series_remove_book(series_id: int, book_id: int, edit: bool = False):
    """Убрать книгу из серии: «убрать» в режиме «Изменить серию» (edit=1 — туда и вернуться) или «×» у не добавленной."""
    try:
        library.remove_from_series(series_id, book_id)
    except library.ValidationError as e:
        return back(f"/series/{series_id}", str(e))
    return RedirectResponse(f"/series/{series_id}{'?edit=1' if edit else ''}", status_code=303)


@router.post("/series/{series_id}/remove-unadded")
async def series_remove_unadded(series_id: int):
    """Убрать из серии все не добавленные книги (подтянулись из Hardcover)."""
    try:
        library.remove_unadded_from_series(current_user_id(), series_id)
    except library.ValidationError as e:
        return back(f"/series/{series_id}", str(e))
    return back(f"/series/{series_id}")


@router.post("/series/{series_id}/delete")
async def series_delete(series_id: int):
    try:
        library.delete_series(series_id)
    except library.ValidationError as e:
        return back(f"/series/{series_id}", str(e))
    return back("/series")


@router.post("/series/{series_id}/refresh")
async def series_refresh(series_id: int):
    try:
        await run_in_threadpool(catalog.refresh_series, series_id)
    except library.ValidationError as e:
        return back(f"/series/{series_id}", str(e))
    return back(f"/series/{series_id}")


# ------------------------------------------------------------------ добавить книгу

@router.get("/add/book", response_class=HTMLResponse)
def add_book_page(request: Request, q: str = "", error: str | None = None, link: int | None = None,
                  fanfic: bool = False):
    """Поиск в Hardcover. Найденные книги, которые уже есть, помечены.
    link=<id книги> — поиск со страницы книги: результат не добавляется, а связывается с ней.
    fanfic=1 — тот же поиск, но найденное добавляется фанфиком."""
    user_id = current_user_id()
    target = queries.book_detail(user_id, link) if link else None
    if link and not target:
        raise HTTPException(404, "Книга не найдена")
    results = []
    q = q.strip()
    if q:
        try:
            results = hardcover_api.search(q)
        except hardcover_api.HardcoverError as e:
            error = str(e)
        known = catalog.known(user_id, [r["id"] for r in results])
        for r in results:
            r["known"] = known.get(r["id"])
    return templates.TemplateResponse(request, "add_book.html",
                                      {"q": q, "results": results, "error": error, "target": target, "f": {},
                                       "fanfic": fanfic and not target})


@router.post("/add/manual")
async def add_manual(request: Request):
    """Книга, которой нет в Hardcover."""
    form = dict(await request.form())
    try:
        book_id = catalog.add_manual(current_user_id(), form)
    except library.ValidationError as e:
        # без редиректа: иначе пропадёт всё, что ввела
        return templates.TemplateResponse(request, "add_book.html", {
            "q": "", "results": [], "error": str(e), "target": None, "f": form, "manual": True})
    return back(f"/book/{book_id}")


@router.post("/add/book")
async def add_book(request: Request):
    form = dict(await request.form())
    kind = "fanfic" if form.get("kind") == "fanfic" else "book"
    try:
        book_id = await run_in_threadpool(catalog.add_from_hardcover, current_user_id(), int(form["hardcover_id"]), kind)
    except (KeyError, ValueError):
        return back("/add/book", "Не выбрана книга")
    except library.ValidationError as e:
        # возвращаемся к тем же результатам поиска
        params = {"q": form.get("q", ""), "error": str(e), **({"fanfic": 1} if kind == "fanfic" else {})}
        return RedirectResponse("/add/book?" + urlencode(params), status_code=303)
    return back(f"/book/{book_id}")


@router.get("/book/{book_id}", response_class=HTMLResponse)
def book_page(request: Request, book_id: int, error: str | None = None, review: str | None = None):
    user_id = current_user_id()
    b = queries.book_detail(user_id, book_id)
    if not b:
        raise HTTPException(404, "Книга не найдена")
    # Тропы на выбор в отзыве: общий список группами, потом «Свои» — отмеченные у этой книги и прежние (частые первыми)
    common = {t for g in library.TROPES.values() for t in g}
    own = [t for t in dict.fromkeys(b["tropes"] + queries.tropes(user_id)) if t not in common]
    tropes = {**library.TROPES, **({"Свои": own} if own else {})}
    return templates.TemplateResponse(request, "book.html", {
        "b": b, "genres": genres.options(b["kind"], b["my_genre"]), "my_genre": genres.manual(b["my_genre"]),
        "auto_genre": genres.auto(b["kind"], b["hardcover_tags"], b["ficbook_meta"]), "series_names": queries.series_names(),
        "error": error, "today": date.today().isoformat(),
        "cols": queries.book_collections(user_id, book_id) if b.get("in_library") else [],
        "open_review": review == "1" and b.get("status") in ("finished", "dnf"),
        "RV": {"moods": library.MOODS, "moods_hidden": library.MOODS_HIDDEN, "paces": library.PACES, "driven": library.DRIVEN,
               "liked": library.LIKED, "reread": library.REREAD, "tropes": tropes}})


async def _book_action(request: Request, book_id: int, action) -> RedirectResponse:
    form = dict(await request.form())
    try:
        action(form)
    except library.ValidationError as e:
        return back(f"/book/{book_id}", str(e))
    return back(f"/book/{book_id}")


@router.post("/book/{book_id}")
async def book_save(request: Request, book_id: int):
    form = dict(await request.form())
    try:
        just_finished = library.save_book(current_user_id(), book_id, form)
    except library.ValidationError as e:
        return back(f"/book/{book_id}", str(e))
    # Только что дочитала (на странице книги или «Прочитано» на главной) — сразу окно отзыва.
    # «Начать читать» с главной (back=/) — остаёмся на главной
    if just_finished:
        return back(f"/book/{book_id}?review=1")
    return back("/" if form.get("back") == "/" else f"/book/{book_id}")


@router.post("/book/{book_id}/review")
async def book_review(request: Request, book_id: int):
    form = await request.form()
    try:
        library.save_review(current_user_id(), book_id, form)
    except library.ValidationError as e:
        return back(f"/book/{book_id}", str(e))
    return back(f"/book/{book_id}")


@router.post("/book/{book_id}/review/delete")
def book_review_delete(book_id: int):
    library.delete_review(current_user_id(), book_id)
    return back(f"/book/{book_id}")


@router.post("/book/{book_id}/file")
async def book_file(request: Request, book_id: int):
    """Ссылка на свой файл книги (Google Диск) — на странице кнопка «Скачать»."""
    return await _book_action(request, book_id, lambda f: library.set_file(current_user_id(), book_id, f.get("file_url")))


@router.post("/book/{book_id}/source")
async def book_source(request: Request, book_id: int):
    """«Где читать»: ссылка на ficbook или другой сайт — на странице кнопка, у ficbook ещё «Обновить с ficbook»."""
    return await _book_action(request, book_id, lambda f: library.set_source(current_user_id(), book_id, f.get("source_url")))


@router.post("/book/{book_id}/series")
async def book_series(request: Request, book_id: int):
    """Уже добавленную книгу — в серию (новую или существующую), с номером."""
    return await _book_action(request, book_id, lambda f: catalog.add_to_series(book_id, f.get("series_name"), f.get("series_position")))


@router.post("/book/{book_id}/tags")
async def book_tags(request: Request, book_id: int):
    return await _book_action(request, book_id, lambda f: library.save_tags(book_id, f))


@router.post("/book/{book_id}/delete")
async def book_delete(book_id: int):
    try:
        kind = library.delete_book(current_user_id(), book_id)
    except library.ValidationError as e:
        return back(f"/book/{book_id}", str(e))
    return back("/fanfics" if kind == "fanfic" else "/books")


@router.post("/book/{book_id}/next")
async def book_next(request: Request, book_id: int):
    return await _book_action(request, book_id,
                              lambda f: library.set_next(current_user_id(), book_id, bool(f.get("is_next"))))


@router.post("/book/{book_id}/add")
async def book_add(request: Request, book_id: int):
    return await _book_action(request, book_id, lambda f: library.add_to_library(current_user_id(), book_id))


@router.post("/book/{book_id}/reads")
async def read_add(request: Request, book_id: int):
    return await _book_action(request, book_id, lambda f: library.add_read(current_user_id(), book_id, f))


@router.post("/book/{book_id}/reads/{read_id}")
async def read_save(request: Request, book_id: int, read_id: int):
    return await _book_action(request, book_id, lambda f: library.save_read(current_user_id(), book_id, read_id, f))


@router.post("/book/{book_id}/refresh")
async def book_refresh(book_id: int):
    try:
        await run_in_threadpool(catalog.refresh_from_hardcover, book_id)
    except library.ValidationError as e:
        return back(f"/book/{book_id}", str(e))
    return back(f"/book/{book_id}")


@router.get("/book/{book_id}/covers", response_class=HTMLResponse)
def covers_page(request: Request, book_id: int):
    """Варианты обложки из Hardcover, Open Library, Google Books — выбрать одну."""
    b = queries.book_detail(current_user_id(), book_id)
    if not b:
        raise HTTPException(404, "Книга не найдена")
    found, failed = covers.candidates(b)
    return templates.TemplateResponse(request, "covers.html", {"b": b, "covers": found, "failed": failed})


@router.get("/book/{book_id}/covers.json")
def covers_json(book_id: int):
    """То же для окна выбора на странице книги: нет вариантов — страница покажет подсказку на месте."""
    b = queries.book_detail(current_user_id(), book_id)
    if not b:
        raise HTTPException(404, "Книга не найдена")
    found, failed = covers.candidates(b)
    return {"covers": found, "failed": failed}


@router.post("/book/{book_id}/ai-description")
def ai_description(book_id: int):
    """Черновик «Подробнее» от Gemini: кнопка в настройках вставляет его в поле, сохраняешь сама."""
    b = queries.book_detail(current_user_id(), book_id)
    if not b:
        raise HTTPException(404, "Книга не найдена")
    try:
        return {"text": ai.write_description(b)}
    except ai.AIError as e:
        return {"error": str(e)}


@router.post("/book/{book_id}/cover")
async def cover_save(request: Request, book_id: int):
    form = dict(await request.form())
    try:
        library.set_cover(book_id, form.get("cover_url"))
    except library.ValidationError as e:
        return back(f"/book/{book_id}", str(e))
    return back(f"/book/{book_id}")


@router.post("/book/{book_id}/link")
async def book_link(request: Request, book_id: int):
    """Связать книгу (или фанфик) с найденной книгой Hardcover."""
    form = dict(await request.form())
    try:
        await run_in_threadpool(catalog.refresh_from_hardcover, book_id, int(form["hardcover_id"]))
    except (KeyError, ValueError):
        return back(f"/book/{book_id}", "Не выбрана книга")
    except library.ValidationError as e:
        return RedirectResponse("/add/book?" + urlencode({"q": form.get("q", ""), "link": book_id,
                                                           "error": str(e)}), status_code=303)
    return back(f"/book/{book_id}")


# Порядок групп в «Книгах» и «Фанфиках»: сначала «Хочу прочитать»,
# «Читаю» — в конце (оно и так на главной)
LIST_ORDER = ("want_to_read", "finished", "paused", "dnf", "skipped", "reading")


def _library_list(request: Request, rows: list[dict], **page):
    groups = {key: [] for key in LIST_ORDER}
    for r in rows:
        groups[r["status"]].append(r)
    # Открыта первая непустая группа — обычно «Читаю»
    open_group = next((k for k, v in groups.items() if v), None)
    return templates.TemplateResponse(request, "library_list.html",
                                      {"groups": groups, "open_group": open_group, **page})


@router.get("/books", response_class=HTMLResponse)
def books_page(request: Request):
    return _library_list(request, queries.books(current_user_id()), title="Книги", booky="/static/img/booky/1-02.webp",
                         add_url="/add/book", add_what="книгу", empty_text="Книг пока нет.", no_series_filter=True)


@router.get("/fanfics", response_class=HTMLResponse)
def fanfics_page(request: Request):
    return _library_list(request, queries.fanfics(current_user_id()), title="Фанфики", booky="/static/img/booky/2-18.webp",
                         add_url="/add/book?fanfic=1", add_what="фанфик", empty_text="Фанфиков пока нет.")


# ------------------------------------------------------------------ подборки

@router.get("/collections", response_class=HTMLResponse)
def collections_page(request: Request, error: str | None = None):
    user_id = current_user_id()
    minis = queries.minis(user_id)
    minis.sort(key=lambda b: b["status"] != "want_to_read")  # на плитке — обложки непрочитанных
    return templates.TemplateResponse(request, "collections.html",
                                      {"cols": queries.collections(user_id), "minis": minis, "error": error})


@router.get("/collections/mini", response_class=HTMLResponse)
def minis_page(request: Request):
    return _library_list(request, queries.minis(current_user_id()), title="МИНИ", booky="/static/img/booky/2-18.webp",
                         auto_note=f"Фанфики до {queries.MINI_PAGES} страниц. Собираются сами, сначала самые короткие.",
                         empty_text=f"Пока пусто: здесь сами появятся фанфики до {queries.MINI_PAGES} страниц.")


@router.get("/collections/{collection_id}", response_class=HTMLResponse)
def collection_page(request: Request, collection_id: int, error: str | None = None):
    user_id = current_user_id()
    c = queries.collection(user_id, collection_id)
    if not c:
        raise HTTPException(404)
    return _library_list(request, queries.collection_books(user_id, collection_id), title=c["name"], collection=c,
                         colors=library.COLLECTION_COLORS, booky=None, error=error,
                         empty_text="Пока пусто. На странице книги нажми «В подборку» и выбери эту.")


@router.post("/collections")
async def collection_create(request: Request):
    """Новая подборка. Из окошка на странице книги (fetch) — ответ JSON, книга сразу в подборке;
    со страницы «Подборки» — переход в новую подборку"""
    form = dict(await request.form())
    book_id = int(form["book_id"]) if (form.get("book_id") or "").isdigit() else None
    js = "application/json" in request.headers.get("accept", "")
    try:
        c = library.create_collection(current_user_id(), form.get("name"), book_id)
    except library.ValidationError as e:
        return JSONResponse({"error": str(e)}, status_code=400) if js else back("/collections", str(e))
    return JSONResponse(c) if js else back(f"/collections/{c['id']}")


@router.post("/collections/{collection_id}/edit")
async def collection_edit(request: Request, collection_id: int):
    form = dict(await request.form())
    try:
        library.update_collection(current_user_id(), collection_id, form.get("name"), form.get("color"))
    except library.ValidationError as e:
        return back(f"/collections/{collection_id}", str(e))
    return back(f"/collections/{collection_id}")


@router.post("/collections/{collection_id}/delete")
def collection_delete(collection_id: int):
    library.delete_collection(current_user_id(), collection_id)
    return back("/collections")


@router.post("/collections/{collection_id}/books/{book_id}")
async def collection_toggle(request: Request, collection_id: int, book_id: int):
    """Галочка в «В подборку ▾» на странице книги: {"on": true/false}. Ответ без перезагрузки страницы"""
    data = await request.json()
    try:
        library.set_in_collection(current_user_id(), collection_id, book_id, bool(data.get("on")))
    except library.ValidationError as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


def _ficbook_form(request: Request, form: dict | None = None, error: str | None = None):
    code = BOOKMARKLET.read_text(encoding="utf-8")
    code = "\n".join(line for line in code.splitlines() if not line.lstrip().startswith("//"))
    # APP_BASE_URL — внешний адрес приложения (Codespaces, хостинг): за прокси base_url бывает localhost
    # RENDER_EXTERNAL_URL Render задаёт сам
    base = os.getenv("APP_BASE_URL") or os.getenv("RENDER_EXTERNAL_URL") or str(request.base_url)
    code = code.replace("__BASE__", base.rstrip("/"))
    return templates.TemplateResponse(request, "add_ficbook.html", {
        "f": form or {}, "error": error, "base": base.rstrip("/"),
        "bookmarklet": "javascript:" + quote(code, safe=""), "shortcut": code})


@router.get("/add/ficbook", response_class=HTMLResponse)
def ficbook_page(request: Request):
    """Форма фанфика. Закладка с ficbook открывает её с данными в адресе после # —
    форма заполняется сама; без закладки её можно заполнить вручную."""
    return _ficbook_form(request)


@router.post("/add/ficbook")
async def ficbook_save(request: Request):
    form = dict(await request.form())
    try:
        book_id = ficbook.save_fanfic(current_user_id(), form)
    except library.ValidationError as e:
        # без редиректа: иначе пропадёт всё, что прислала закладка
        return _ficbook_form(request, form, str(e))
    return back(f"/book/{book_id}")


@router.post("/book/{book_id}/reads/{read_id}/delete")
async def read_delete(request: Request, book_id: int, read_id: int):
    return await _book_action(request, book_id, lambda f: library.delete_read(current_user_id(), book_id, read_id))


# ------------------------------------------------------------------ мастерская epub

@router.get("/workshop", response_class=HTMLResponse)
def workshop_page(request: Request, book: int | None = None):
    """Загрузить epub, поправить, скачать. ?book=<id> — из карточки: название, автор, серия и обложка оттуда."""
    b = queries.book_detail(current_user_id(), book) if book else None
    if book and not b:
        raise HTTPException(404, "Книга не найдена")
    return templates.TemplateResponse(request, "workshop.html", {"b": b, "card": epub.card_meta(b) if b else None})


@router.get("/workshop/find")
def workshop_find(q: str = ""):
    """Что это за книга: среди книг на сайте, в Hardcover, в Google Books (русские издания).
    Источник, который не ответил, — в failed; остальные показываются."""
    q = q.strip()
    if not q:
        return {"results": [], "failed": []}
    jobs = {"Мои книги": lambda: [{"source": "Мои книги", "book_id": b["id"], "title": b["title_ru"] or b["title"],
                                   "authors": b["authors"] or "", "series": b["series"] or "", "cover": b["cover_url"],
                                   "in_library": b["in_library"]} for b in queries.find_books(current_user_id(), q)],
            "Hardcover": lambda: [{"source": "Hardcover", "hc_id": r["id"], "title": r["title"], "authors": r["authors"],
                                   "series": r["series"], "cover": r["cover"], "year": r["year"]} for r in hardcover_api.search(q)[:8]],
            "Google Books": lambda: [{"source": "Google Books", "title": c["title"], "authors": c["authors"], "series": "",
                                      "cover": c["url"]} for c in (covers._google_ru(q, None) if covers.CYRILLIC.search(q)
                                                                   else covers._google(q))[:6]]}
    results, failed = [], []
    with ThreadPoolExecutor(len(jobs)) as pool:
        futures = {name: pool.submit(job) for name, job in jobs.items()}
        for name, future in futures.items():
            try:
                results += future.result()
            except Exception:  # noqa: BLE001 — не ответил один источник: показываем остальные
                failed.append(name)
    # Hardcover и Google на русский запрос отвечают чем попало («Кубанский огонь» на «Бриллиантовый огонь»):
    # оставляем, где совпали хотя бы 2/3 слов запроса (из двух слов — оба)
    words = {w for w in re.findall(r"\w{3,}", q.lower())}
    def relevant(r):
        hay = f"{r['title']} {r['authors']} {r['series']}".lower()
        return not words or sum(w in hay for w in words) * 3 >= len(words) * 2
    return {"results": [r for r in results if r["source"] == "Мои книги" or relevant(r)], "failed": failed}


@router.get("/workshop/pick")
def workshop_pick(book: int | None = None, hc: int | None = None):
    """Выбрали найденную книгу: название, автор, серия + варианты обложек."""
    if book:
        b = queries.book_detail(current_user_id(), book)
        if not b:
            raise HTTPException(404, "Книга не найдена")
        meta, main = epub.card_meta(b), b.get("cover_url")
    elif hc:
        try:
            h = hardcover_api.book(hc)
        except hardcover_api.HardcoverError as e:
            return JSONResponse({"error": str(e)}, status_code=502)
        if not h:
            raise HTTPException(404, "Такой книги в Hardcover нет")
        bs = sorted((s for s in h.get("book_series") or [] if s.get("series") and not s.get("compilation")),
                    key=lambda s: not s.get("featured"))
        pos = bs[0].get("position") if bs else None
        meta = {"title": h["title"], "authors": [a["name"] for a in hardcover_api.authors_of(h)],
                "series": bs[0]["series"]["name"] if bs else "", "series_index": f"{float(pos):g}" if pos is not None else ""}
        main = (h.get("image") or {}).get("url")
        b = {"title": h["title"], "authors": ", ".join(meta["authors"]), "hardcover_id": hc, "cover_url": main}
    else:
        raise HTTPException(400, "Не выбрана книга")
    found, _ = covers.candidates(b)
    variants = ([{"url": main, "source": "Основная", "label": ""}] if main else []) + found
    return {"meta": meta, "cover": main, "covers": variants, "book_id": book}


@router.post("/workshop/inspect")
async def workshop_inspect(request: Request):
    """Что внутри загруженного файла — до изменений (файл нигде не сохраняется)."""
    form = await request.form()
    data = await form["file"].read() if hasattr(form.get("file"), "read") else b""
    try:
        return await run_in_threadpool(epub.inspect, data)
    except epub.EpubError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@router.post("/workshop/build")
async def workshop_build(request: Request):
    """Тот же файл ещё раз + выбранное на странице -> исправленный epub на скачивание.
    Что сделано — в заголовке X-Report (страница показывает списком)."""
    result = await _workshop_epub(await request.form())
    if isinstance(result, JSONResponse):
        return result
    content, report = result
    return Response(content, media_type="application/epub+zip",
                    headers={"X-Report": quote(json.dumps(report, ensure_ascii=False))})


@router.post("/workshop/kindle")
async def workshop_kindle(request: Request):
    """То же, что «Скачать», но файл уходит письмом на Kindle (Gmail API). Ответ — что сделано и куда ушло."""
    form = await request.form()
    result = await _workshop_epub(form)
    if isinstance(result, JSONResponse):
        return result
    content, report = result
    try:
        to = await run_in_threadpool(kindle.send, content, form.get("filename") or "book.epub", form.get("title", "").strip())
    except kindle.KindleError as e:
        return JSONResponse({"error": str(e), "report": report}, status_code=502)
    return {"report": report, "to": to}


async def _workshop_epub(form) -> tuple[bytes, list[str]] | JSONResponse:
    """Собирает исправленный epub из формы мастерской; ошибка — JSON с понятным текстом."""
    data = await form["file"].read() if hasattr(form.get("file"), "read") else b""
    try:
        cover_src = form.get("cover_src", "keep")
        image = None
        if cover_src == "url":
            image = await run_in_threadpool(epub.fetch_image, form.get("cover_url", ""))
        elif cover_src == "file" and hasattr(form.get("cover_file"), "read"):
            image = await form["cover_file"].read()
        box = tuple(float(x) for x in form["crop"].split(",")) if form.get("crop") else None
        text = await form["cover_text"].read() if hasattr(form.get("cover_text"), "read") else None  # надпись — PNG со страницы
        per_page = int(form["per_page"]) if form.get("pages") and form.get("per_page") else None
        content, report = await run_in_threadpool(
            epub.build, data, fixes={f for f in epub.FIXES if form.get(f)},
            title=form.get("title", "").strip(), authors=[a.strip() for a in form.get("authors", "").split(",") if a.strip()],
            series=form.get("series", "").strip(), index=form.get("series_index", "").strip(),
            cover=image, box=box, change_cover=cover_src != "none" and (image is not None or box is not None or bool(text)),
            per_page=max(200, min(per_page, 20000)) if per_page else None, cover_text=text or None)
    except epub.EpubError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    except ValueError:
        return JSONResponse({"error": "Странные значения в форме — обнови страницу и попробуй ещё раз"}, status_code=400)
    return content, report
