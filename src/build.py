#!/usr/bin/env python3
"""Сборка lorange-motion.html — одного самодостаточного файла прототипа движения.

    python -I src/build.py

Берём:   src/template.html, src/motion.css, src/motion.js,
         src/data/prices.ts и src/data/site.ts (данные редизайна — без изменений),
         assets/img, assets/fonts.
Получаем: lorange-motion.html — открывается двойным кликом, без сети и сборки.
Все повторяющиеся блоки (прайс, мастера, акции, отзывы) генерируются из данных,
поэтому цифры и даты в прототипе — те же, что в редизайне.
"""
from __future__ import annotations

import base64
import html
import json
import re
import sys
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC, ASSETS, DATA = ROOT / "src", ROOT / "assets", ROOT / "src" / "data"
OUT = ROOT / "lorange-motion.html"
BUILD_DAY = date(2026, 12, 27)  # дата сборки: на неё делим акции на действующие и завершённые
NBSP = "\u00a0"
MONTHS = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()


# ---------------------------------------------------------------- типографика
def nb(s: str) -> str:
    """Порт nb() из src/utils/typo.ts редизайна: неразрывные пробелы по правилам русской типографики."""
    short = r"(в|во|к|ко|с|со|о|у|и|а|я|на|не|по|за|из|от|до|для|при)"
    s = re.sub(rf"(^|[\s(«]){short}\s+", lambda m: m.group(1) + m.group(2) + NBSP, s, flags=re.I)
    s = re.sub(r"\s+—", NBSP + "—", s)
    s = re.sub(r"(\d)\s+(?=\d{3}(\D|$))", r"\1" + NBSP, s)
    s = re.sub(r"(\d)\s+(₽|%|см²|минут|минуты|часа|лет|год|года|месяц|оцен|отзыв|декабря|апреля)", r"\1" + NBSP + r"\2", s)
    s = re.sub(r"№\s+", "№" + NBSP, s)
    return s


def t(s: str) -> str:
    """Текст в HTML: типографика, экранирование, NBSP в виде &nbsp; (видно в исходнике)."""
    return html.escape(nb(s), quote=False).replace(NBSP, "&nbsp;")


def attr(s: str) -> str:
    return html.escape(nb(s), quote=True).replace(NBSP, "&#160;")


def plural(n: int, forms: list[str]) -> str:
    n, d = abs(n) % 100, abs(n) % 10
    return forms[2] if 10 < n < 20 else forms[1] if 1 < d < 5 else forms[0] if d == 1 else forms[2]


def until_date(p: dict) -> date | None:
    if not p.get("until"):
        return None
    return date(*map(int, p["until"].split("-")))


def is_active(p: dict) -> bool:
    d = until_date(p)
    return d is None or BUILD_DAY <= d


def until_label(p: dict) -> str:
    d = until_date(p)
    return f"до {d.day} {MONTHS[d.month - 1]}"


# ---------------------------------------------------------------- данные из TS
def extract(src: str, name: str) -> str:
    """Вырезает литерал `export const NAME… = { … }` скобочным балансом."""
    m = re.search(r"export const " + re.escape(name) + r"\b[^=]*=", src)
    if not m:
        raise ValueError(f"нет export const {name}")
    depth, start, in_str, j = 0, None, False, m.end()
    while j < len(src):
        ch = src[j]
        if in_str:
            if ch == "\\":
                j += 2
                continue
            if ch == '"':
                in_str = False
        elif ch == '"':
            in_str = True
        elif ch in "[{":
            if depth == 0:
                start = j
            depth += 1
        elif ch in "]}":
            depth -= 1
            if depth == 0:
                return src[start : j + 1]
        j += 1
    raise ValueError(f"не закрыт литерал {name}")


def drop_trailing_commas(s: str) -> str:
    """Убирает висячие запятые перед ] и } (в TS они разрешены, в JSON — нет) вне строк."""
    out: list[str] = []
    i, n = 0, len(s)
    in_str = False
    while i < n:
        ch = s[i]
        if in_str:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(s[i + 1])
                i += 2
                continue
            if ch == '"':
                in_str = False
            i += 1
            continue
        if ch == '"':
            in_str = True
        elif ch == ",":
            j = i + 1
            while j < n and s[j] in " \t\r\n":
                j += 1
            if j < n and s[j] in "]}":
                i += 1
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def to_json(text: str, ids: dict | None = None) -> str:
    """TS-литерал → JSON: ключи в кавычки, идентификаторы (имена импортов) → имена файлов."""
    out: list[str] = []
    i, n, in_str = 0, len(text), False
    while i < n:
        ch = text[i]
        if in_str:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if ch == '"':
                in_str = False
            i += 1
            continue
        if ch == '"':
            in_str = True
            out.append(ch)
            i += 1
            continue
        m = re.match(r"([A-Za-z_]\w*)\s*:", text[i:])
        if m and "".join(out).rstrip()[-1:] in "{,":
            out.append(json.dumps(m.group(1)) + m.group(0)[len(m.group(1)) :])
            i += m.end()
            continue
        m = re.match(r"[A-Za-z_]\w*", text[i:])
        if m and ids and m.group(0) in ids:
            out.append(json.dumps(ids[m.group(0)]))
            i += m.end()
            continue
        out.append(ch)
        i += 1
    return drop_trailing_commas("".join(out))


def load_data() -> dict:
    prices = (DATA / "prices.ts").read_text(encoding="utf-8")
    site = (DATA / "site.ts").read_text(encoding="utf-8")
    ids = dict(re.findall(r'import (\w+) from "\.\./assets/img/([^"]+)\.webp"', site))
    d = {"CATEGORIES": json.loads(to_json(extract(prices, "CATEGORIES")))}
    for name in ("SITE", "GROUPS", "MASTERS", "WORKS", "REVIEWS", "PROMOS", "FAQ"):
        d[name] = json.loads(to_json(extract(site, name), ids))
    return d


# ---------------------------------------------------------------- генерация блоков
def img(stem: str, w: int, h: int, alt: str, lazy: bool = True) -> str:
    loading = ' loading="lazy" decoding="async"' if lazy else ' fetchpriority="high" decoding="async"'
    return f'<img src="{{{{img:{stem}}}}}" width="{w}" height="{h}"{loading} alt="{attr(alt)}">'


SLICE = (
    '<svg class="dir-glyph" viewBox="0 0 28 28" aria-hidden="true" focusable="false">'
    '<circle cx="14" cy="14" r="13" fill="currentColor"/>'
    '<path d="M14 2v24M2 14h24M5.5 5.5l17 17M22.5 5.5l-17 17" stroke="#fff" stroke-width="1.6"/></svg>'
)
ARROW = (
    '<svg class="dir-arrow" viewBox="0 0 20 20" aria-hidden="true" focusable="false">'
    '<path d="M3 10h13M11 5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" '
    'stroke-linecap="round" stroke-linejoin="round"/></svg>'
)


def gen_categories(d: dict) -> str:
    return "\n".join(
        f'<li class="dir" data-reveal><a class="dir-link" href="#uslugi/{c["id"]}">{SLICE}'
        f'<div class="dir-main"><div class="dir-top"><h3>{t(c["title"])}</h3>'
        f'<span class="dir-from">{t(c["from"])}</span></div>'
        f'<p class="dir-short">{t(c["short"])}</p></div>{ARROW}</a></li>'
        for c in d["CATEGORIES"]
    )


COUNT = (
    '<span class="count" data-count aria-hidden="true" hidden>' + '<span class="u"><b>–</b><i></i></span>' * 3
    + "</span>" + '<span class="sr-only" data-sr></span>'
)


def gen_promo_card(p: dict) -> str:
    until = p.get("until")
    badge = (
        f'<p class="badge" data-badge><span>{t(p["term"])}</span>{COUNT}</p>' if until
        else f'<p class="promo-term">{t(p["term"])}</p>'
    )
    return (
        f'<li class="promo" data-reveal data-title="{attr(p["title"])}" data-price="{attr(p["price"])}" '
        f'data-term="{attr(p["term"])}"' + (f' data-until="{until}"' if until else "") + ">"
        f'<p class="promo-price">{t(p["price"])}</p>'
        f'<div class="promo-body"><h3>{t(p["title"])}</h3><p class="promo-text">{t(p["text"])}</p>{badge}</div>'
        f'<button type="button" class="btn btn-secondary" data-book="service={attr(p["service"])}">Записаться'
        f'<span class="sr-only"> на&nbsp;акцию «{t(p["title"])}»</span></button></li>'
    )


def gen_promo_old(p: dict) -> str:
    return (
        f'<li class="promo promo--old" data-title="{attr(p["title"])}"><span class="promo-old-title">{t(p["title"])}</span>'
        f"&nbsp;— {t(p['price'])}. {t(p['term'])}. Акция завершилась.</li>"
    )


def gen_promos(d: dict) -> str:
    """Действующие акции — карточками, завершённые на дату сборки — строками архива."""
    act = "\n".join(gen_promo_card(p) for p in d["PROMOS"] if is_active(p))
    old = "\n".join(gen_promo_old(p) for p in d["PROMOS"] if not is_active(p))
    return act, old


def master_row(m: dict) -> str:
    if m.get("photo"):
        ava = img(m["photo"], 216, 216, f"{m['name']}, {m['role'].lower()}")
    else:
        ava = '<span class="ava-ph" aria-hidden="true">[ЗАМЕНИТЬ<br>ФОТО]</span>'
    return (
        f"{ava}<div class=\"mrow-body\"><h4>{t(m['name'])}</h4><p class=\"mrow-role\">{t(m['role'])}</p>"
        f'<p class="mrow-since">{t(m["since"])}</p><p class="mrow-skills">{t(m["skills"])}</p>'
        f'<button type="button" class="link link-block" data-book="master={attr(m["name"])}">Записаться к&nbsp;мастеру'
        f'<span class="sr-only">: {t(m["name"])}</span></button></div>'
    )


def gen_masters_home(d: dict) -> str:
    group = d["GROUPS"][0]
    rows = "".join(f'<li class="mrow" data-reveal>{master_row(m)}</li>' for m in d["MASTERS"] if m["group"] == group)
    return f'<div class="mgroup"><h3>{t(group)}</h3><ul class="mlist" data-reveal-group>{rows}</ul></div>'


def gen_masters_cards(d: dict) -> str:
    return "\n".join(
        f'<li class="mrow" data-reveal data-group="{attr(m["group"])}">{master_row(m)}</li>' for m in d["MASTERS"]
    )


def gen_works(d: dict, limit: int | None) -> str:
    return "\n".join(
        f'<li class="work" data-reveal="slice"><figure><div class="work-img">'
        f'{img(w["src"], 320, 427, "Работа мастера салона: " + w["title"].lower())}</div>'
        f'<figcaption><b>{t(w["title"])}</b>' + (f'<span class="work-by">{t(w["by"])}</span>' if w.get("by") else "")
        + "</figcaption></figure></li>"
        for w in d["WORKS"][: limit or len(d["WORKS"])]
    )


def gen_reviews(d: dict, limit: int | None) -> str:
    return "\n".join(
        f'<li class="review" data-reveal><blockquote><p>«{t(r["text"])}»</p><footer><b>{t(r["name"])}</b>, {t(r["date"])}'
        f'<span class="review-topic">{t(r["topic"])} · отзыв с&nbsp;lorange.ru</span></footer></blockquote></li>'
        for r in d["REVIEWS"][: limit or len(d["REVIEWS"])]
    )


def gen_faq(d: dict) -> str:
    return "\n".join(
        f'<details class="acc-item"><summary class="acc-summary"><h3>{t(f["q"])}</h3>'
        f'<span class="acc-plus" aria-hidden="true">+</span></summary>'
        f'<div class="acc-body"><p>{t(f["a"])}</p><p class="acc-src">Источник: сайт салона, {t(f["date"])}</p></div></details>'
        for f in d["FAQ"]
    )


def gen_price_nav(d: dict) -> str:
    items = ['<li><a class="chip" href="#uslugi" data-cat="">Все услуги</a></li>']
    items += [f'<li><a class="chip" href="#uslugi/{c["id"]}" data-cat="{c["id"]}">{t(c["title"])}</a></li>' for c in d["CATEGORIES"]]
    items.append('<li class="flow-li" aria-hidden="true"><span class="flow"></span></li>')
    return "\n".join(items)


def gen_price(d: dict) -> str:
    norm = lambda s: s.lower().replace("ё", "е")  # как в поиске редизайна
    out = []
    for n, c in enumerate(d["CATEGORIES"]):
        groups = ""
        for g in c["groups"]:
            rows = "".join(
                f'<li class="row" data-search="{attr(norm(c["title"] + " " + (g.get("title") or "") + " " + r[0]))}">'
                f"<span>{t(r[0])}</span><span class=\"row-price\">{t(r[1])}</span></li>"
                for r in g["rows"]
            )
            groups += '<div class="grp">' + (f'<h3>{t(g["title"])}</h3>' if g.get("title") else "")
            groups += f'<ul class="rows">{rows}</ul></div>'
        note = f'<p class="cat-note">{t(c["note"])}</p>' if c.get("note") else ""
        out.append(
            f'<details class="cat" id="uslugi/{c["id"]}" data-cat="{c["id"]}"' + (" open" if n == 0 else "") + ">"
            f'<summary class="cat-summary"><h2>{t(c["title"])}</h2><span class="cat-from">{t(c["from"])}</span>'
            f'<span class="acc-plus" aria-hidden="true">+</span></summary>'
            f'<div class="cat-body">{note}{groups}<div class="cat-foot">'
            f'<button type="button" class="btn btn-secondary" data-book="service={attr(c["title"])}">Записаться'
            f'<span class="sr-only">: {t(c["title"])}</span></button></div></div></details>'
        )
    return "\n".join(out)


def gen_tabs(d: dict) -> str:
    items = ['<li><button type="button" class="chip tab" data-group="" aria-pressed="true">Все</button></li>']
    items += [
        f'<li><button type="button" class="chip tab" data-group="{attr(g)}" aria-pressed="false">{t(g)}</button></li>'
        for g in d["GROUPS"]
    ]
    items.append('<li class="flow-li" aria-hidden="true"><span class="flow"></span></li>')
    return "\n".join(items)


def gen_form(d: dict) -> str:
    s = d["SITE"]
    service_opts = "".join(f"<option>{t(c['title'])}</option>" for c in d["CATEGORIES"]) + "<option>Подарочный сертификат</option>"
    master_opts = "".join(f"<option>{t(m['name'])}</option>" for m in d["MASTERS"])
    ext = ' target="_blank" rel="noopener noreferrer"'
    return f"""<form class="bform" novalidate data-form autocomplete="on">
<div class="fbox"><label class="label" for="f-name">Имя (обязательно)</label><input class="field" id="f-name" name="name" autocomplete="given-name" required aria-describedby="f-name-e"><p class="err" id="f-name-e" hidden><span class="err-mark" aria-hidden="true">⚠</span> Напишите имя&nbsp;— хотя бы две буквы.</p></div>
<div class="fbox"><label class="label" for="f-phone">Телефон (обязательно)</label><input class="field" id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required aria-describedby="f-phone-e"><p class="err" id="f-phone-e" hidden><span class="err-mark" aria-hidden="true">⚠</span> Введите номер из&nbsp;10 или 11 цифр, например +7&nbsp;902&nbsp;000-00-00.</p></div>
<div class="fbox"><label class="label" for="f-service">Услуга</label><select class="field" id="f-service" name="service"><option value="">Помогите выбрать</option>{service_opts}</select></div>
<div class="fbox"><label class="label" for="f-master">Мастер</label><select class="field" id="f-master" name="master"><option value="">Любой свободный</option>{master_opts}</select></div>
<div class="fbox"><label class="label" for="f-date">Удобный день</label><input class="field" id="f-date" name="date" type="date" aria-describedby="f-date-e"><p class="err" id="f-date-e" hidden><span class="err-mark" aria-hidden="true">⚠</span> Эта дата уже прошла. Выберите сегодняшнюю или более позднюю.</p></div>
<div class="fbox"><label class="label" for="f-time">Время</label><select class="field" id="f-time" name="time"><option value="">Любое</option><option>Утро, 9:30–12:00</option><option>День, 12:00–16:00</option><option>Вечер, 16:00–19:30</option></select></div>
<div class="fbox fbox--full"><label class="label" for="f-comment">Комментарий</label><p class="hint" id="f-comment-h">Например, длина волос или что хотите изменить</p><textarea class="field" id="f-comment" name="comment" rows="3" aria-describedby="f-comment-h"></textarea></div>
<div class="fbox fbox--full"><div class="consent"><input class="check" id="f-consent" name="consent" type="checkbox" aria-describedby="f-consent-e"><label for="f-consent">Даю согласие на&nbsp;обработку персональных данных (обязательно). <a class="link" href="{s["consent"]}"{ext}>Текст согласия</a> и&nbsp;<a class="link" href="{s["policy"]}"{ext}>политика конфиденциальности</a></label></div><p class="err" id="f-consent-e" hidden><span class="err-mark" aria-hidden="true">⚠</span> Отметьте согласие&nbsp;— без него мы не&nbsp;можем принять заявку.</p></div>
<div class="fbox fbox--full"><button type="submit" class="btn btn-primary" data-submit><span class="spin" aria-hidden="true"></span><span data-label>Записаться</span></button></div>
<p class="sr-only" data-form-live aria-live="polite"></p>
</form>"""


def gen_done(d: dict) -> str:
    s = d["SITE"]
    return f"""<div class="done" data-done role="status" hidden>
<svg class="done-badge" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false"><path class="done-drop" d="M32 4C28 16 8 26 8 38a24 24 0 1 0 48 0C56 26 36 16 32 4Z"/><path class="done-check" d="M21 39l8 8 15-19" pathLength="1"/></svg>
<h3 class="done-title" tabindex="-1">Осталось отправить заявку</h3>
<p class="done-note">Это прототип: форма ещё не&nbsp;подключена к&nbsp;салону, поэтому сама заявка никуда не&nbsp;ушла. Отправьте её письмом или позвоните.</p>
<pre class="done-text" data-text></pre>
<div class="done-actions"><a class="btn btn-primary" data-mail>Отправить письмом</a><a class="btn btn-secondary" href="{s["phoneHref"]}">Позвонить</a><button type="button" class="link link-block" data-copy>Скопировать текст</button><button type="button" class="link link-block" data-edit>Изменить заявку</button></div>
</div>"""


STARS = "".join(f'<use href="#star" x="{x}"/>' for x in (0, 21, 42, 63, 84))


def gen_ratings(d: dict) -> str:
    """4,9 на картах: звёзды (aria-hidden) + источник и число оценок — как ссылка."""
    s = d["SITE"]
    items = [("Яндекс Карты", "326 оценок", s["yandex"]), ("2ГИС", "438 оценок", s["gis"])]
    return '<ul class="ratings" data-stars aria-label="Оценки на картах">' + "".join(
        f'<li><a class="rating" href="{html.escape(href)}" target="_blank" rel="noopener noreferrer">'
        f'<span class="rating-num">4,9</span>'
        f'<span class="stars" aria-hidden="true"><span class="stars-base"><svg viewBox="0 0 104 20" focusable="false">{STARS}</svg></span>'
        f'<span class="stars-fill"><svg viewBox="0 0 104 20" focusable="false">{STARS}</svg></span></span>'
        f'<span class="rating-txt"><span class="rating-src">{name}</span><span class="rating-n">{t(n)}</span></span></a></li>'
        for name, n, href in items
    ) + "</ul>"


def gen_contacts(d: dict) -> str:
    s = d["SITE"]
    ext = ' target="_blank" rel="noopener noreferrer"'
    messengers = "".join(
        f'<a class="link link-block" href="{s[k]}"{ext}>{name}</a>'
        for name, k in (("Telegram", "telegram"), ("MAX", "max"), ("ВКонтакте", "vk"))
    )
    return f"""<div class="contacts">
<dl>
<div><dt>Адрес</dt><dd>{t(s["address"])}</dd></div>
<div><dt>Часы работы</dt><dd>{t(s["hours"])}</dd></div>
<div><dt>Телефоны</dt><dd class="row-wrap"><a class="link link-block" href="{s["phoneHref"]}"><span class="nowrap">{phone(s["phone"])}</span></a><a class="link link-block" href="{s["cityPhoneHref"]}"><span class="nowrap">{phone(s["cityPhone"])}</span></a></dd></div>
<div><dt>Почта</dt><dd><a class="link link-block" href="mailto:{s["email"]}">{s["email"]}</a></dd></div>
<div><dt>Напишите нам</dt><dd class="row-wrap">{messengers}</dd></div>
</dl>
<div class="mapbox"><div class="mapbox-start">
<svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="10" r="2.5"/></svg>
<p class="title">{t("Комсомольский пр-т, 48а, 1 этаж")}</p>
<button type="button" class="btn btn-secondary" data-map>Показать карту</button>
<a class="link link-block" href="{s["yandex"]}"{ext}>{t("Построить маршрут в Яндекс Картах")}</a>
</div></div>
</div>"""


def phone(s: str) -> str:
    """+7 (902) 600-68-33 → неразрывный номер."""
    return s.replace(" ", NBSP)


def gen_license(d: dict) -> str:
    s = d["SITE"]
    return "\n".join(
        f"<p>{x}</p>"
        for x in (
            t(f"Лицензия на медицинскую деятельность {s['license']}."),
            t("ООО «Лоранж-Профи», ИНН 7448055990, ОГРН 1037402548908, КПП 744801001."),
            f'<a class="link" href="{s["claim"]}" target="_blank" rel="noopener noreferrer">{t("Как подать претензию")}</a>',
        )
    )


def gen_footer_legal(d: dict) -> str:
    s = d["SITE"]
    return "\n".join(
        f"<p>{x}</p>"
        for x in (
            t("© 2003–2026 ООО «Лоранж-Профи». ИНН 7448055990, ОГРН 1037402548908, КПП 744801001."),
            t(f"Лицензия на медицинскую деятельность {s['license']}."),
            t("Сайт носит информационный характер. Материалы и цены не являются публичной офертой (статья 437 ГК РФ). Есть противопоказания, нужна консультация специалиста."),
        )
    )


# ---------------------------------------------------------------- сборка
def data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def inline_assets(text: str) -> str:
    def rep(m: re.Match) -> str:
        kind, name = m.group(1), m.group(2)
        if kind == "img":
            return data_uri(ASSETS / "img" / f"{name}.webp", "image/webp")
        return data_uri(ASSETS / "fonts" / f"{name}.woff2", "font/woff2")
    return re.sub(r"\{\{(img|font):([a-z0-9-]+)\}\}", rep, text)


def build() -> str:
    d = load_data()
    promos_active, promos_archive = gen_promos(d)
    gen = {
        "categories": gen_categories(d),
        "promos_active": promos_active,
        "promos_archive": promos_archive,
        "masters_home": gen_masters_home(d),
        "works_home": gen_works(d, 6),
        "reviews_home": gen_reviews(d, 3),
        "faq_home": gen_faq(d),
        "form_inline": gen_form(d),
        "done_inline": gen_done(d),
        "form_dialog": gen_form(d).replace('="f-', '="d-'),  # вторая копия формы — в окне записи
        "done_dialog": gen_done(d),
        "price_nav": gen_price_nav(d),
        "price": gen_price(d),
        "tabs": gen_tabs(d),
        "masters_cards": gen_masters_cards(d),
        "works_all": gen_works(d, None),
        "reviews_all": gen_reviews(d, None),
        "ratings": gen_ratings(d),
        "contacts": gen_contacts(d),
        "license": gen_license(d),
        "footer_legal": gen_footer_legal(d),
    }
    tpl = (SRC / "template.html").read_text(encoding="utf-8")

    def rep(m: re.Match) -> str:
        kind, name = m.group(1), m.group(2)
        if kind == "gen":
            return gen[name]
        if kind == "css":
            return inline_assets((SRC / "motion.css").read_text(encoding="utf-8"))
        if kind == "js":
            return inline_assets((SRC / "motion.js").read_text(encoding="utf-8"))
        return inline_assets(m.group(0))

    out = re.sub(r"\{\{(gen|css|js|img|font):([a-z0-9_-]+)\}\}", rep, tpl)
    out = inline_assets(out)  # в сгенерированных блоках (мастера, работы) остались {{img:…}}
    if "{{" in re.sub(r"data:[a-z/0-9.+-]+;base64,[A-Za-z0-9+/=]+", "", out):
        raise SystemExit("В шаблоне остался незаполненный плейсхолдер: " + str(re.findall(r"\{\{[^}]*\}\}", out)[:3]))
    return out


# ---------------------------------------------------------------- проверка типографики
class TextGrab(HTMLParser):
    """Собирает текстовые узлы вне <script>/<style> вместе с номером строки."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.skip, self.items, self.line = 0, [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        self.line = self.getpos()[0]

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip and data.strip():
            self.items.append((self.getpos()[0], data))


def typo_check(doc: str) -> list[str]:
    g = TextGrab()
    g.feed(doc)
    short = r"(?:в|во|к|ко|с|со|о|у|и|а|я|на|не|по|за|из|от|до|для|при)"
    rules = [
        ("пробел после короткого предлога/союза", re.compile(rf"(?<![\w-])(?i:{short}) (?:[«(]?[A-Za-zА-ЯЁа-яё\d])")),
        ("пробел перед тире", re.compile("[^\\S\u00a0]—")),
        ("дефис вместо тире", re.compile(r"\s-\s")),
        ("пробел в числе", re.compile(r"\d \d{3}(?!\d)")),
        ("пробел перед ₽/%", re.compile(r"\d [₽%]")),
        ("прямые кавычки", re.compile(r'"')),
    ]
    problems = []
    for line, text in g.items:
        s = html.unescape(text)
        for name, rx in rules:
            m = rx.search(s)
            if m:
                problems.append(f"  строка {line}: {name}: …{s.strip()[max(0, m.start() - 24): m.end() + 24].strip()}…")
    return problems


if __name__ == "__main__":
    doc = build()
    OUT.write_text(doc, encoding="utf-8", newline="\n")
    problems = typo_check(doc)
    print(f"OK  {OUT.name}  {OUT.stat().st_size / 1024:.0f} КБ")
    print("типографика: " + ("замечаний нет" if not problems else f"{len(problems)} замечаний"))
    for p in problems:
        print(p)
    sys.exit(1 if problems else 0)
