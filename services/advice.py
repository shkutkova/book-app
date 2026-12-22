"""Что посоветует привидение-помощник: фанфик из «Хочу прочитать», больше всего похожий на то, что нравилось.
Вкус складывается из оценок, избранного и отмеченного в отзывах («что понравилось»); низкие оценки и «Брошено» — в минус.
Всё считается по своей библиотеке, без внешних сервисов."""
import math

from services.genres import _key
from services.library import MOODS

KIND = "fanfic"  # пока советуем только фанфики; вкус при этом учитывает и книги
LIMIT = 12
# Метки «ни о чём»: стоят почти у всего и вкус не описывают
DULL = {_key(t) for t in ("fiction", "general", "audiobook", "adult", "adult fiction", "ebook", "novel", "literature", "Fan Fiction")}
# Тропы из отзыва названы не так, как метки ficbook
ALIAS = {_key(a): _key(b) for a, b in {
    "Enemies to lovers": "от врагов к возлюбленным", "Friends to lovers": "от друзей к возлюбленным", "Slow burn": "слоуберн",
    "Fake dating": "фиктивные отношения", "Soulmates": "соулмейты", "Forbidden love": "запретные отношения",
    "Second chance": "второй шанс", "хэппи-энд": "счастливый финал", "обретённая семья": "обретенные семьи",
    "загадка / детектив": "детектив", "временные петли": "временная петля"}.items()}


def _tags(b: dict) -> dict[str, tuple[str, float]]:
    """Метки: ключ -> (как показать, вес). Пейринг говорит о вкусе больше метки, настроение и фандом — меньше."""
    hc, fb = b["hardcover_tags"] or {}, b["ficbook_meta"] or {}
    out = {}
    for names, w in ((hc.get("moods"), .4), (b["fandoms"], .5), (hc.get("genres"), 1), (fb.get("tags"), 1), (b["pairings"], 1.5)):
        for t in names or []:
            k = _key(t)
            out[ALIAS.get(k, k)] = (MOODS.get(t.lower(), t), w)
    return {k: v for k, v in out.items() if k and k not in DULL}


def _authors(b: dict) -> set[str]:
    return {a for a in (b["authors"] or "").split(", ") if a and not a.endswith("(перевод)")}


def _opinion(b: dict) -> float:
    """Насколько понравилась: 5 — +1, 4 — +0,4, 3 — чуть в минус; избранное — ещё +0,5. Ничего не отмечено — 0."""
    if b["status"] == "dnf":
        return -.6
    if b["status"] != "finished":
        return 0
    return ((float(b["rating"]) - 3.25) / 1.75 if b["rating"] else 0) + (.5 if b["is_favorite"] else 0)


def tips(books: list[dict]) -> list[dict]:
    """Советы, лучшие первыми: [{id, t, a, c, pages, why}]."""
    want = [b for b in books if b["kind"] == KIND and b["status"] == "want_to_read" and not b["is_next"]]
    tags = {b["id"]: _tags(b) for b in books}
    known = [(b, _opinion(b)) for b in books]
    known = [(b, w) for b, w in known if w or b["tropes"]]

    # отношение к каждой метке и автору: сумма мнений, приглушённая, если встречались всего раз-два
    total, count, who = {}, {}, {}
    for b, w in known:
        for k in tags[b["id"]]:
            total[k] = total.get(k, 0) + w
            count[k] = count.get(k, 0) + 1
        for t in b["tropes"] or []:  # отмечено «понравилось» — весомее, чем просто метка хорошей книги
            k = ALIAS.get(_key(t), _key(t))
            total[k] = total.get(k, 0) + 1
            count[k] = count.get(k, 0) + 1
        for a in _authors(b):
            who[a] = who.get(a, 0) + w
    seen = {}
    for t in tags.values():
        for k in t:
            seen[k] = seen.get(k, 0) + 1

    out = []
    for b in want:
        mine = tags[b["id"]]
        # редкая метка говорит о вкусе больше, чем та, что стоит у всех
        part = {k: total[k] / (count[k] + 2) * w * math.log(1 + len(books) / seen[k]) for k, (_, w) in mine.items() if k in total}
        author = max((who.get(a, 0) for a in _authors(b)), default=0)
        score = sum(part.values()) / math.sqrt(max(len(mine), 4)) + max(min(author, 1.5), -1) * .6
        if score <= 0:
            continue
        good = sorted((k for k in part if part[k] > 0), key=lambda k: -part[k])
        out.append((score, b, good, author))
    out.sort(key=lambda x: -x[0])
    return [{"id": b["id"], "t": b["title_ru"] or b["title"], "a": b["authors"] or "", "c": b["cover_url"], "pages": b["pages"],
             "why": _why(b, good, author, known, tags)} for _, b, good, author in out[:LIMIT]]


def _why(b: dict, good: list[str], author: float, known: list, tags: dict) -> str:
    """«Похоже на «А» (5) и «Б» (избранное). Тебе такое нравится: слоуберн, ангст.»"""
    top = set(good[:5])
    near = sorted(((len(top & tags[x["id"]].keys()) * w, x) for x, w in known if w > 0), key=lambda p: -p[0])
    like = [x for n, x in near[:2] if n > 0]
    bits = []
    if author > 0:
        bits.append("Этот автор тебе уже нравился.")
    if like:
        bits.append("Похоже на " + " и ".join(f"«{x['title_ru'] or x['title']}» ({_mark(x)})" for x in like) + ".")
    if good:
        bits.append("Тебе такое нравится: " + ", ".join(tags[b["id"]][k][0] for k in good[:4]) + ".")
    return " ".join(bits)


def _mark(x: dict) -> str:
    return f"твоя оценка {float(x['rating']):g}".replace(".", ",") if x["rating"] else "в избранном"
