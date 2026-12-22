"""Жанр книги или фанфика — один, для статистики. Поставленный вручную («Мой жанр») главнее;
нет его — определяется по меткам: у книг Hardcover, у фанфиков ficbook. В базе вычисленный жанр не хранится."""
import re

# «Fan Fiction» из Notion — это тип, а не жанр: у фанфика жанр всё равно определяется по меткам
NOT_GENRE = {"Fan Fiction"}

# Правила проверяются сверху вниз, побеждает первое совпадение: редкое — выше, частое — ниже.
# Метки сравниваются без регистра, пробелов и знаков: «dark-romance» = «DarkRomance» = «Dark Romance»
BOOK_RULES = {
    "Mafia Romance": ["mafia", "mafia romance"],
    "Dark Romance": ["dark romance", "bully romance"],
    "Dark Academia": ["dark academia", "dark college"],
    "Dark Fantasy": ["dark fantasy"],
    "Urban Fantasy": ["urban fantasy", "urban", "paranormal", "paranormal romance"],
    "Fantasy": ["fantasy", "science fiction & fantasy", "epic fantasy", "high fantasy", "romantasy", "fantasy romance"],
    "Фантастика / антиутопия": ["science fiction", "dystopian", "dystopian present or future"],
    "Romance": ["romance", "contemporary romance", "sports romance", "young adult romance", "new adult romance",
                "romantic suspense", "suspense romantique", "romantic comedy", "monster romance", "mm romance", "erotica"],
    "Триллер / детектив": ["thriller", "thrillers", "mystery", "murder mystery", "suspense", "crime", "mystery & detective"],
}
FANFIC_RULES = {
    "Дарк": ["дарк", "тёмное фэнтези"],
    "Детектив / триллер": ["детектив", "триллер", "нуар", "неонуар"],
    "Юмор": ["юмор", "ромком", "стёб", "comedy & humor"],
    "Приключения": ["приключения", "экшн", "adventure"],
    "PWP": ["pwp"],
    "Ангст": ["ангст"],
    "Драма": ["драма", "мелодрама", "трагедия"],
    "Флафф / повседневность": ["флафф", "повседневность"],
    "Романтика": ["романтика", "romance"],
}
# Второй проход — только если выше ничего не подошло: по косвенным меткам
FANFIC_WEAK = {
    "Дарк": ["элементы дарка"],
    "Детектив / триллер": ["элементы детектива"],
    "Юмор": ["чёрный юмор", "элементы юмора", "элементы юмора / элементы стёба", "пошлый юмор"],
    "Ангст": ["элементы ангста", "hurt/comfort"],
    "Флафф / повседневность": ["элементы флаффа"],
    "Романтика": ["элементы романтики", "развитие отношений", "сложные отношения", "слоуберн", "борьба за отношения",
                  "от врагов к возлюбленным", "любовь/ненависть", "отношения втайне", "служебный роман"],
    "Драма": ["элементы драмы"],
}
RULES = {"book": BOOK_RULES, "fanfic": FANFIC_RULES}


def _key(tag: str) -> str:
    return re.sub(r"[\W_]", "", tag.lower().replace("ё", "е"))


_KEYS = {kind: [(name, {_key(t) for t in tags}) for name, tags in rules]
         for kind, rules in (("book", [*BOOK_RULES.items()]), ("fanfic", [*FANFIC_RULES.items(), *FANFIC_WEAK.items()]))}


def auto(kind: str, hardcover_tags: dict | None, ficbook_meta: dict | None) -> str | None:
    """Жанр по меткам; None — подходящих меток нет."""
    tags = list((hardcover_tags or {}).get("genres") or [])
    if kind == "fanfic":
        tags += (ficbook_meta or {}).get("tags") or []
    # «Fiction / Fantasy / Dark Fantasy» — ещё и по частям
    keys = {_key(p) for t in tags for p in (t, *t.split(" / "))}
    return next((name for name, want in _KEYS[kind] if keys & want), None)


def manual(name: str | None) -> str | None:
    """«Мой жанр», если это действительно жанр."""
    return name if name and name not in NOT_GENRE else None


def genre_of(kind: str, mine: str | None, hardcover_tags: dict | None, ficbook_meta: dict | None) -> str | None:
    return manual(mine) or auto(kind, hardcover_tags, ficbook_meta)


def options(kind: str, mine: str | None) -> list[str]:
    """Что предложить в «Мой жанр»: список для этого типа и уже стоящий жанр, если его там нет."""
    names = list(RULES[kind])
    return names + ([mine] if manual(mine) and mine not in names else [])
