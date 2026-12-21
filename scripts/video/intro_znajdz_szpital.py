#!/usr/bin/env python3
"""Film-przewodnik „Jak mogę znaleźć swój szpital?” — od katalogu szpitali do karty szpitala (przykład: SP ZOZ w Lesku).

Dwa formaty (`--format`): `desktop` — film poziomy 1920×1080 (okno 1600×900), `telefon` — pionowy 1080×1920 z mobilnym
układem strony. W obu: obraz strony w ramce, pod nim napisy wtopione w obraz; lektor czyta te same zdania.

Wymaga zbudowanej strony (`npm run build` → `dist/`), Pythona z `playwright` (Chromium), `Pillow`, `numpy` i `wilga`
(lektor: lion-ai/wilga, licencja CC BY-NC 4.0 — tylko użycie niekomercyjne, z podaniem autora); ffmpeg z systemu albo
z `imageio-ffmpeg`. Skrypt sam uruchamia lokalny serwer `dist/`.

    pip install wilga
    python3 scripts/video/intro_znajdz_szpital.py              # → filmy/jak-znalezc-swoj-szpital.mp4 + .srt
    python3 scripts/video/intro_znajdz_szpital.py --format telefon   # → …/jak-znalezc-swoj-szpital-telefon.mp4
    python3 scripts/video/intro_znajdz_szpital.py --voice marta --keep-frames

Scenariusz: strona główna → menu „Szpitale” → wyszukiwarka katalogu („Lesko”; desktop: klik w kropkę na mapie) → karta szpitala → krótki przegląd
zakładek Działalność, Struktura, Finanse, Umowa NFZ (w każdej: szybkie przewinięcie bez stopki i jedna liczba).
Tempo wyznacza lektor: scena trwa tyle co kwestia. Mechanika nagrania: `recorder.py`.
Liczby w tekście lektora (Lesko, 2025) pochodzą z karty szpitala; po zmianie danych sprawdź je na karcie.
"""

from __future__ import annotations

import argparse
import asyncio
import html
import re
import shutil
import subprocess
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

import recorder as rec_mod
from recorder import DESKTOP, PHONE, Line, Narrator, Recorder, compose, serve_dist

ROOT = Path(__file__).resolve().parents[2]


def video_dir() -> Path:
    """Filmy w folderze `filmy/` głównego katalogu repo (w `.gitignore`; także przy pracy w worktree)."""
    try:
        common = subprocess.check_output(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT, text=True).strip()
        main = Path(common).parent
    except (OSError, subprocess.CalledProcessError):
        main = ROOT
    return main / "filmy"
PORT = 8799
BASE = f"http://127.0.0.1:{PORT}"
HOSPITAL = "/szpitale/6881197430-09"
QUERY = "Lesko"
TITLE = "Jak mogę znaleźć swój szpital?"
FORMATS = {"desktop": DESKTOP, "telefon": PHONE}


def card_top() -> int:
    """Na karcie szpitala nagłówek strony i pasek zakładek zostają u góry ekranu: sekcję przewijamy tuż pod nie."""
    return 125 if rec_mod.L.touch else 165


def px(v: float) -> float:
    """Margines powiększenia w px okna: na desktopie okno jest szersze, więc margines większy."""
    return v if rec_mod.L.touch else v * 2.5

VOICE_CREDIT = "Głos lektora: Wilga (lion-ai), licencja CC BY-NC 4.0"

# Kwestie lektora: zdanie albo para (napis, wymowa). Wymowa słowna tam, gdzie model czytałby inaczej (adres, lata, kwoty).
# „NFZ” model czyta literami z przerwami („en ef zet”); wymowa jednym słowem, odmieniona: „enefzet”.
SITE = ("funduszdanych.pl", "fundusz danych kropka pe el")
NARRATION: dict[str, list[str | tuple[str, str]]] = {
    "intro": [TITLE],
    "home": [(f"Na {SITE[0]} każdy szpital z umową z NFZ ma swoją kartę.", f"Na {SITE[1]} każdy szpital z umową z enefzetem ma swoją kartę.")],
    # Klucz z sufiksem formatu: tekst zależy od układu strony (na telefonie menu jest za przyciskiem).
    "step1:desktop": [("Kliknij „Szpitale” w menu.", "Kliknij Szpitale w menu.")],
    "step1:telefon": [("Otwórz menu i wybierz „Szpitale”.", "Otwórz menu i wybierz Szpitale.")],
    "catalog": [("Tu są wszystkie szpitale z umową z NFZ.", "Tu są wszystkie szpitale z umową z enefzetem."), "Wpisz swoje miasto. Na przykład Lesko."],
    "found": ["Jest! Szpital w Lesku, w Bieszczadach."],
    "step3:desktop": ["Kliknij kropkę i gotowe."],
    "step3:telefon": ["Kliknij nazwę i gotowe."],
    "card": ["To karta szpitala.", "Na górze są najważniejsze liczby: hospitalizacje, zgony i łóżka."],
    "tabs": ["Niżej są cztery zakładki. Przejrzyjmy je krótko."],
    "dzial": [
        "Działalność pokazuje, ile i co leczy szpital.",
        ("W 2025 r. szpital miał o jedną czwartą mniej hospitalizacji niż rok wcześniej.",
         "W dwa tysiące dwudziestym piątym roku szpital miał o jedną czwartą mniej hospitalizacji niż rok wcześniej."),
    ],
    "struktura": [
        "Struktura to oddziały, łóżka i budynki.",
        ("Szpital w Lesku ma 72 łóżka szpitalne w pięciu oddziałach.", "Szpital w Lesku ma siedemdziesiąt dwa łóżka szpitalne w pięciu oddziałach."),
    ],
    "finanse": [
        "Finanse pochodzą ze sprawozdań finansowych szpitala.",
        ("W 2025 r. koszty przekroczyły przychody, a strata netto wyniosła prawie 17 mln zł.",
         "W dwa tysiące dwudziestym piątym roku koszty przekroczyły przychody, a strata netto wyniosła prawie siedemnaście milionów złotych."),
        ("A zobowiązania pod koniec 2025 r. wyniosły 121 mln zł.",
         "A zobowiązania pod koniec dwa tysiące dwudziestego piątego roku wyniosły sto dwadzieścia jeden milionów złotych."),
    ],
    "umowa": [
        ("Umowa NFZ pokazuje, ile i za co płaci Fundusz.", "Umowa z enefzetem pokazuje, ile i za co płaci Fundusz."),
        ("W 2025 r. umowy z NFZ były warte prawie 58 mln zł.",
         "W dwa tysiące dwudziestym piątym roku umowy z enefzetem były warte prawie pięćdziesiąt osiem milionów złotych."),
    ],
    "end": ["Tak wygląda karta każdego szpitala z sieci szpitali."],
    "outro": [(f"Znajdź swój szpital na {SITE[0]}/szpitale.", f"Znajdź swój szpital na {SITE[1]}, ukośnik szpitale.")],
}

# Wspólny prostokąt rodziców elementów (np. trzy liczby w jednym wierszu nagłówka karty), px okna.
UNION_BOX_JS = """(sel) => {
  const rs = [...document.querySelectorAll(sel)].map((e) => e.parentElement.getBoundingClientRect());
  const x = Math.min(...rs.map((r) => r.left)), y = Math.min(...rs.map((r) => r.top));
  return { x, y, width: Math.max(...rs.map((r) => r.right)) - x, height: Math.max(...rs.map((r) => r.bottom)) - y };
}"""

# Najdalsze przewinięcie, przy którym stopka strony jeszcze nie wchodzi w kadr.
NO_FOOTER_JS = "(gap) => Math.max(0, document.querySelector('footer').getBoundingClientRect().top + scrollY - innerHeight - gap)"


ASSET_BASE_CSS = """
html, body { background: transparent !important; margin: 0; }
body > * { display: none !important; }
#fd-asset { display: block !important; position: fixed; inset: 0; }
.fd-card { position: absolute; inset: 0; background: var(--color-background-soft); display: flex; flex-direction: column;
  justify-content: center; font-family: var(--font-body), sans-serif; color: var(--color-text); }
.fd-brand { display: flex; align-items: center; font-family: var(--font-display), sans-serif; color: var(--color-heading); letter-spacing: -.02em; }
.fd-brand .fd-mark { background: var(--color-primary); display: grid; place-items: center; }
.fd-brand .fd-mark svg { color: #fff; }
.fd-eyebrow { font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: var(--color-primary); }
.fd-title { font-family: var(--font-display), sans-serif; letter-spacing: -.045em; color: var(--color-heading); font-weight: 400; }
.fd-sub { line-height: 1.4; color: var(--color-text-secondary); }
.fd-steps { display: flex; }
.fd-step { background: #fff; border: 1px solid var(--color-border); }
.fd-step b { display: block; font-family: var(--font-display), sans-serif; letter-spacing: .1em; text-transform: uppercase;
  color: var(--color-primary); font-weight: 600; }
.fd-url { font-family: var(--font-display), sans-serif; color: var(--color-primary); letter-spacing: -.02em; }
.fd-credit { position: absolute; color: var(--color-text-tertiary); }
.fd-sub-line { position: absolute; left: 50%; transform: translateX(-50%); width: max-content; text-wrap: balance; background: rgba(28,53,52,.94);
  color: #fff; text-align: center; font-family: var(--font-body), sans-serif; font-weight: 500; line-height: 1.3; letter-spacing: -.005em; }
"""
# Rozmiary plansz dla filmu poziomego (1920×1080) i pionowego (1080×1920).
ASSET_SIZE_CSS = {
    "desktop": """
.fd-card { padding: 0 160px 90px; }
.fd-brand { gap: 18px; font-size: 34px; margin-bottom: 64px; }
.fd-brand .fd-mark { width: 64px; height: 64px; border-radius: 16px; }
.fd-brand .fd-mark svg { width: 38px; height: 38px; }
.fd-eyebrow { font-size: 22px; margin-bottom: 26px; }
.fd-title { font-size: 104px; line-height: 1.04; margin: 0 0 36px; max-width: 1450px; }
.fd-title.fd-small { font-size: 84px; }
.fd-sub { font-size: 34px; max-width: 1300px; }
.fd-steps { gap: 28px; margin-top: 48px; }
.fd-step { flex: 1; border-radius: 18px; padding: 28px 30px; font-size: 28px; line-height: 1.35; }
.fd-step b { font-size: 22px; margin-bottom: 10px; }
.fd-url { font-size: 46px; margin-top: 40px; }
.fd-credit { right: 160px; top: 64px; font-size: 18px; }
.fd-sub-line { border-radius: 14px; padding: 12px 28px 14px; }
""",
    "telefon": """
.fd-card { padding: 0 90px 260px; }
.fd-brand { gap: 22px; font-size: 44px; margin-bottom: 80px; }
.fd-brand .fd-mark { width: 84px; height: 84px; border-radius: 22px; }
.fd-brand .fd-mark svg { width: 50px; height: 50px; }
.fd-eyebrow { font-size: 30px; margin-bottom: 34px; }
.fd-title { font-size: 132px; line-height: 1.02; margin: 0 0 48px; }
.fd-title.fd-small { font-size: 104px; }
.fd-sub { font-size: 42px; }
.fd-steps { flex-direction: column; gap: 24px; margin-top: 20px; }
.fd-step { border-radius: 24px; padding: 30px 36px; font-size: 40px; line-height: 1.3; }
.fd-step b { font-size: 28px; margin-bottom: 8px; }
.fd-url { font-size: 58px; margin-top: 56px; }
.fd-credit { left: 90px; top: 80px; font-size: 26px; }
.fd-sub-line { border-radius: 18px; padding: 14px 30px 16px; }
""",
}


def asset_css(fmt: str) -> str:
    """Plansze i napisy rysuje przeglądarka na stronie portalu: kroje i kolory strony (zmienne CSS z globals.css)."""
    lay = rec_mod.L
    return ASSET_BASE_CSS + ASSET_SIZE_CSS[fmt] + (
        f".fd-sub-line {{ bottom: {lay.caption_bottom}px; max-width: {lay.caption_max_w}px; font-size: {lay.caption_font}px; }}\n")


def caption_html(text: str) -> str:
    """Napis: liczba z jednostką i skrót roku bez łamania wiersza („17 mln zł”, „2025 r.”)."""
    out = html.escape(text)
    out = re.sub(r"(\d) (?=mln|tys\.|zł|r\.)", "\\1&nbsp;", out)
    return re.sub(r"(mln|tys\.) zł", "\\1&nbsp;zł", out)


async def render_assets(browser, tmp: Path, texts: list[str], fmt: str) -> tuple[Image.Image, Image.Image, dict[str, Image.Image]]:
    lay = rec_mod.L
    page = await browser.new_page(viewport={"width": lay.out_w, "height": lay.out_h}, device_scale_factor=1, color_scheme="light")
    await page.goto(f"{BASE}/o-danych")
    await page.wait_for_load_state("networkidle")
    mark = await page.evaluate("document.querySelector('header a[href=\"/\"] svg')?.outerHTML || ''")
    await page.add_style_tag(content=asset_css(fmt))
    await page.evaluate("document.body.insertAdjacentHTML('beforeend', '<div id=\"fd-asset\"></div>')")
    tmp.mkdir(parents=True, exist_ok=True)
    path = tmp / "asset.png"

    async def shot(inner: str, transparent: bool) -> Image.Image:
        await page.evaluate("(h) => { document.getElementById('fd-asset').innerHTML = h; }", inner)
        await page.evaluate("document.fonts.ready")
        await page.screenshot(path=str(path), omit_background=transparent)
        return Image.open(path).copy()

    brand = f'<div class="fd-brand"><span class="fd-mark">{mark}</span>funduszdanych.pl</div>'
    intro = await shot(
        f'<div class="fd-card">{brand}<div class="fd-eyebrow">Przewodnik</div>'
        f'<h1 class="fd-title">{html.escape(TITLE)}</h1>'
        '<div class="fd-sub">Przykład: szpital w Lesku.</div></div>', False)
    outro = await shot(
        f'<div class="fd-card"><div class="fd-credit">{html.escape(VOICE_CREDIT)}</div>{brand}'
        '<h1 class="fd-title fd-small">Znajdź swój szpital</h1>'
        '<div class="fd-steps">'
        f'<div class="fd-step"><b>Krok 1</b>{"Menu → „Szpitale”" if rec_mod.L.touch else "Otwórz „Szpitale” w menu"}</div>'
        '<div class="fd-step"><b>Krok 2</b>Wpisz miasto, nazwę albo NIP</div>'
        f'<div class="fd-step"><b>Krok 3</b>{"Kliknij nazwę" if rec_mod.L.touch else "Kliknij kropkę albo nazwę"} i przejrzyj zakładki</div></div>'
        '<div class="fd-url">funduszdanych.pl/szpitale</div></div>', False)
    captions = {}
    for text in dict.fromkeys(texts):
        captions[text] = await shot(f'<div class="fd-sub-line">{caption_html(text)}</div>', True)
    await page.close()
    return intro, outro, captions


async def scroll_through(r: Recorder, target: float, dur: float) -> None:
    """Przewiń w dół, ale nie dalej niż do miejsca, w którym w kadr wchodzi stopka."""
    limit = await r.page.evaluate(NO_FOOTER_JS, 24)
    await r.scroll_to(min(target, limit), dur=dur)


async def tab_overview(r: Recorder, name: str, line: Line, scroll_end: float, focus, heading, pad: float = 16,
                       more: tuple = ()) -> None:
    """Zakładka karty w skrócie: dotyk zakładki, szybkie przewinięcie przy pierwszym zdaniu, jedna liczba w powiększeniu przy drugim.
    `more`: pary (nagłówek, element albo funkcja async zwracająca prostokąt) dla kolejnych zdań kwestii — przy każdym
    przewinięcie do sekcji i powiększenie liczby."""
    lay = rec_mod.L
    # Najpierw powrót w górę karty (do zakładek), dopiero potem klik: bez skoku w górę po kliknięciu.
    await r.zoom_out(dur=0.5, wait=False)
    if await r.page.evaluate("window.scrollY") > 300:
        await r.scroll_to(300, dur=1.0)
        await r.wait(0.25)
    await r.click(r.page.get_by_role("tab", name=name, exact=True), dur=0.6)
    await r.wait(0.3)
    r.say(line)
    await scroll_through(r, scroll_end, dur=max(1.4, r.sentence_len(0) - 0.9))
    await r.at(1)
    await r.scroll_into_view(heading, top=card_top(), dur=0.9)
    # Powiększenie samo wskazuje liczbę: palec zasłaniałby tekst.
    await r.zoom_element(focus, pad=px(pad), dur=0.8, max_scale=1.45, wait=False)
    for i, (more_heading, more_focus) in enumerate(more, start=2):
        await r.at(i)
        await r.zoom_out(dur=0.4, wait=False)
        await r.scroll_into_view(more_heading, top=card_top(), dur=0.8)
        if callable(more_focus):
            await r.zoom_box(await more_focus(), pad=px(pad), dur=0.8, max_scale=1.45, wait=False)
        else:
            await r.zoom_element(more_focus, pad=px(pad), dur=0.8, max_scale=1.45, wait=False)
    await r.hold(0.4)


async def scenario(r: Recorder, lines: dict[str, Line]) -> None:
    page = r.page
    lay = rec_mod.L

    async def debt_box() -> dict:
        """Finanse: kafel „Zobowiązania <rok>” i wykres zobowiązań w latach pod nim (lewa kolumna sekcji)."""
        tile = await page.get_by_text(re.compile(r"^Zobowiązania 20\d\d$")).first.locator("xpath=..").bounding_box()
        chart = await page.get_by_role("heading", name="Zobowiązania razem w latach").first.locator("xpath=..").bounding_box()
        x, y = min(tile["x"], chart["x"]), tile["y"]
        return {"x": x, "y": y, "width": max(tile["x"] + tile["width"], chart["x"] + chart["width"]) - x,
                "height": chart["y"] + chart["height"] - y}

    # --- Strona główna → menu → „Szpitale” ---------------------------------------------
    # Jedno zdanie o portalu przy nagłówku strony (bez skakania po elementach), potem menu w rytm polecenia.
    await page.goto(f"{BASE}/")
    await page.wait_for_load_state("networkidle")
    await r.start()
    r.say(lines["home"])
    if lay.touch:
        await r.scroll_to(250, dur=1.2)
    await r.zoom_element(page.locator("h1").first, pad=px(18), dur=1.4, max_scale=1.3, wait=False)
    await r.hold(0.0)
    r.say(lines["step1"])
    nav = page.locator("#portal-navigation")
    if lay.touch:
        await r.zoom_out(dur=0.6, wait=False)
        await r.scroll_to(0, dur=0.6)
        await r.click(page.get_by_role("button", name="Otwórz menu"), dur=0.6, pause=0.1)
        await r.wait(0.5)
    else:
        await r.zoom_element(nav, pad=60, dur=0.8, max_scale=1.5, wait=False)
    await r.click(nav.get_by_role("link", name="Szpitale", exact=True), dur=0.7, pause=0.2)
    await page.wait_for_url("**/szpitale")
    await page.wait_for_load_state("networkidle")

    # --- Katalog szpitali: wyszukiwarka (na telefonie lista zamiast mapy) -------------------
    await r.hold(0.0)
    r.say(lines["catalog"])
    head = await page.evaluate(UNION_BOX_JS, 'main [class*="PageHeader-module"][class*="unit"]')
    h1 = await page.locator("h1").first.bounding_box()
    await r.zoom_box((h1["x"], h1["y"], max(head["x"] + head["width"], h1["x"] + h1["width"]) - h1["x"], head["y"] + head["height"] - h1["y"]),
                     pad=px(12), dur=0.9, max_scale=1.3, wait=False)
    await r.at(1)
    search = page.locator('input[type="search"][placeholder^="Nazwa, miasto"]')
    await r.zoom_out(dur=0.5, wait=False)
    await r.scroll_into_view(search, top=180 if lay.touch else 210, dur=0.8)
    await r.zoom_element(search, pad=px(30), dur=0.6, max_scale=1.4, wait=False)
    await r.click(search, dx=0.25, dur=0.5, pause=0.1)
    await r.wait(max(0.0, r.sentence_len(1) * 0.45 - 1.4))
    await r.lift()
    await r.type(QUERY, delay=0.11)
    await r.hold(0.0)

    result = page.get_by_role("link", name=re.compile("ZDROWOTNEJ W LESKU")).filter(visible=True).first
    await r.zoom_out(dur=0.5, wait=False)
    if lay.touch:
        # Telefon: katalog pokazuje listę; wynik w powiększeniu.
        await r.scroll_into_view(result, top=230, dur=0.8)
        r.say(lines["found"])
        rbox = await result.bounding_box()
        await r.zoom_box((16, rbox["y"] - 50, lay.view_w - 32, rbox["height"] + 90), pad=10, dur=0.8, max_scale=1.45, wait=False)
        await r.move(rbox["x"] + rbox["width"] * 0.4, rbox["y"] + rbox["height"] + 40, dur=0.8)
    else:
        # Desktop: mapa wyróżnia znaleziony szpital, lista obok podaje nazwę.
        await r.scroll_into_view(page.locator("main svg").filter(visible=True).first, top=95, dur=0.8)
        dbox = await page.locator('main svg circle:not([class*="mapDotOff"])').first.bounding_box()
        r.say(lines["found"])
        await r.zoom_box((dbox["x"] - 170, dbox["y"] - 120, 340 + dbox["width"], 240), pad=0, dur=0.8, max_scale=1.44, wait=False)
        await r.move(dbox["x"] + dbox["width"] / 2, dbox["y"] + dbox["height"] / 2, dur=0.8)
    await r.hold(0.1)
    r.say(lines["step3"])
    # Telefon: dotyk nazwy na liście; desktop: klik w kropkę na mapie — kropka szpitala z kartą od razu otwiera kartę.
    target = result if lay.touch else page.locator('main svg circle[role="button"]:not([class*="mapDotOff"])').first
    await r.click(target, dx=0.5 if not lay.touch else 0.4, dy=0.5 if not lay.touch else 0.4, dur=0.6, pause=0.15)
    await page.wait_for_url(f"**{HOSPITAL}")
    # Oddalenie od razu po otwarciu karty: powiększenie miejsca kropki nie ma sensu na nowej stronie.
    await r.zoom_out(dur=0.7, wait=False)
    await page.wait_for_load_state("networkidle")
    await r.hold(0.0)

    # --- Karta szpitala: liczby i zakładki ---------------------------------------------
    r.say(lines["card"])
    await r.zoom_element(page.locator("h1").first, pad=px(16), dur=0.9, max_scale=1.3, wait=False)
    await r.move(lay.view_w * 0.6, lay.view_h * 0.3, dur=0.8)
    await r.at(1)
    # Telefon: liczby w jednym wierszu pod tytułem; desktop: kafle 2×2 obok tytułu (prostokąt kafli = ich wspólna lista).
    kpis = await page.evaluate(UNION_BOX_JS, 'main [class*="kpiUnit"]' if lay.touch else 'main dl:has([class*="kpiUnit"]) > *')
    await r.zoom_box(kpis, pad=px(14), dur=0.8, max_scale=1.45, wait=False)
    for k in (0.15, 0.5, 0.85):
        await r.move(kpis["x"] + kpis["width"] * k, kpis["y"] + kpis["height"] / 2 + 14, dur=0.45)
        await r.wait(0.3)
    await r.hold(0.1)
    await r.zoom_out(dur=0.6, wait=False)
    tabs = page.get_by_role("tablist").first
    r.say(lines["tabs"])
    await r.zoom_element(tabs, pad=px(10), dur=0.8, max_scale=1.35, wait=False)
    for name in ("Działalność", "Struktura", "Finanse", "Umowa NFZ"):
        await r.move_to(page.get_by_role("tab", name=name, exact=True), dy=0.8, dur=0.4)
        await r.wait(0.2)
    await r.hold(0.1)

    # --- Zakładki: każda w skrócie -------------------------------------------------------
    # Działalność (otwarta): szybkie przewinięcie, potem wykres lat z dymkiem przy spadku w ostatnim roku.
    await r.zoom_out(dur=0.5, wait=False)
    r.say(lines["dzial"])
    await scroll_through(r, 2600, dur=max(1.4, r.sentence_len(0) - 0.5))
    await r.at(1)
    ile = page.locator("h2", has_text="Ile?").first
    await r.scroll_into_view(ile, top=card_top(), dur=0.9)
    # Bez dotykania wykresu: na telefonie dotyk otwiera panel „Szczegóły”, który zasłania wykres.
    chart = await page.locator(".js-plotly-plot").first.bounding_box()
    await r.zoom_box(chart, pad=px(8), dur=1.0, max_scale=1.2, wait=False)
    await r.hold(0.4)

    await tab_overview(r, "Struktura", lines["struktura"], 800,
                       page.get_by_text("Leczenie szpitalne", exact=True).first.locator("xpath=../.."),
                       page.locator("h2", has_text="Z czego składa się szpital?").first)
    await tab_overview(r, "Finanse", lines["finanse"], 3600,
                       page.get_by_text("Koszty przekroczyły przychody", exact=False).first,
                       page.locator("h2", has_text="Czy szpital pokrywa koszty?").first,
                       more=((page.locator("h2", has_text="Ile szpital jest winien?").first, debt_box),))
    await tab_overview(r, "Umowa NFZ", lines["umowa"], 3600,
                       page.get_by_text("Umowy z NFZ 2025", exact=True).first.locator("xpath=../.."),
                       page.locator("h2", has_text="Ile NFZ płaci szpitalowi?").first, pad=24)

    # --- Powrót na górę ---------------------------------------------------------------
    await r.zoom_out(dur=0.6, wait=False)
    r.say(lines["end"])
    await r.scroll_to(0, dur=1.6)
    await r.stop()


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--format", choices=sorted(FORMATS), default="desktop", help="desktop: poziomy 1920×1080, telefon: pionowy 1080×1920")
    parser.add_argument("--out", type=Path, help="plik wyjściowy (domyślnie filmy/jak-znalezc-swoj-szpital[-telefon].mp4 w głównym katalogu repo)")
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--voice", default="jerzy", help="głos Wilgi: dorota, marta, zosia, nela, tomasz, kuba, jerzy")
    parser.add_argument("--speed", type=float, default=1.0, help="tempo lektora (1.0 = jak model)")
    parser.add_argument("--keep-frames", action="store_true", help="zostaw klatki nagrania (katalog obok pliku wyjściowego)")
    args = parser.parse_args()
    if args.out is None:
        suffix = "" if args.format == "desktop" else f"-{args.format}"
        args.out = video_dir() / f"jak-znalezc-swoj-szpital{suffix}.mp4"
    if not (args.dist / "szpitale.html").is_file():
        raise SystemExit(f"Brak zbudowanej strony w {args.dist}: uruchom `npm run build`.")
    frame_dir = args.out.with_name(args.out.stem + "-klatki")
    rec_mod.use(FORMATS[args.format])
    lay = rec_mod.L

    narrator = Narrator(voice=args.voice, speed=args.speed)
    # Kwestie z sufiksem „:format” zastępują wspólny klucz tylko w swoim formacie.
    script = {key: v for key, v in NARRATION.items() if ":" not in key}
    script |= {key.split(":")[0]: v for key, v in NARRATION.items() if key.endswith(f":{args.format}")}
    lines = {key: narrator.line(*sentences) for key, sentences in script.items()}
    print(f"Lektor ({args.voice}): {sum(line.duration for line in lines.values()):.1f} s mowy.")

    serve_dist(args.dist, PORT)
    async with async_playwright() as p:
        # Bez tej flagi screencast oddaje klatki w px CSS, mimo `device_scale_factor`.
        browser = await p.chromium.launch(args=[f"--force-device-scale-factor={lay.dsf}"])
        # Jasny motyw niezależnie od ustawień systemu (strona ma też tryb ciemny).
        # Szerokość okna daje mobilny układ strony; zdarzenia myszy zostają (dymki wykresów i mapy działają).
        context = await browser.new_context(viewport={"width": lay.view_w, "height": lay.view_h}, device_scale_factor=lay.dsf,
                                            locale="pl-PL", color_scheme="light")
        await context.add_init_script(rec_mod.cursor_js())
        page = await context.new_page()
        r = Recorder(page=page, frame_dir=frame_dir)
        await scenario(r, lines)
        print(f"Nagranie: {r.t_end - r.t_start:.1f} s, {len(r.frames)} klatek.")
        texts = [text for line in lines.values() for _, _, text in line.sentences]
        intro, outro, captions = await render_assets(browser, frame_dir, texts, args.format)
        await browser.close()
    compose(r, args.out, intro, outro, captions, lines["intro"], lines["outro"])
    if not args.keep_frames:
        shutil.rmtree(frame_dir, ignore_errors=True)
    print(f"Film: {args.out}\nNapisy: {args.out.with_suffix('.srt')}")


if __name__ == "__main__":
    asyncio.run(main())
