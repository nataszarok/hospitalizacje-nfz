#!/usr/bin/env python3
"""Film-przewodnik „Jak mogę znaleźć swój szpital?” — od katalogu szpitali do karty szpitala (przykład: SP ZOZ w Lesku).

Wymaga zbudowanej strony (`npm run build` → `dist/`), Pythona z `playwright` (Chromium), `Pillow`, `numpy` i `wilga`
(lektor: lion-ai/wilga, licencja CC BY-NC 4.0 — tylko użycie niekomercyjne, z podaniem autora); ffmpeg z systemu albo
z `imageio-ffmpeg`. Skrypt sam uruchamia lokalny serwer `dist/`.

    pip install wilga
    python3 scripts/video/intro_znajdz_szpital.py              # → data_exports/wideo/jak-znalezc-swoj-szpital.mp4 + .srt
    python3 scripts/video/intro_znajdz_szpital.py --voice marta --keep-frames

Scenariusz: strona główna → menu „Szpitale” → wyszukiwarka katalogu („Lesko”) → karta szpitala → krótki przegląd
zakładek Działalność, Struktura, Finanse, Umowa NFZ (w każdej: szybkie przewinięcie i jedna liczba).
Tempo wyznacza lektor: scena trwa tyle co kwestia. Mechanika nagrania: `recorder.py`.
Liczby w tekście lektora (Lesko, 2025) pochodzą z karty szpitala; po zmianie danych sprawdź je na karcie.
"""

from __future__ import annotations

import argparse
import asyncio
import html
import re
import shutil
from pathlib import Path

from PIL import Image
from playwright.async_api import async_playwright

import recorder as rec_mod
from recorder import DSF, OUT_H, OUT_W, VIEW_H, VIEW_W, Line, Narrator, Recorder, compose, serve_dist

ROOT = Path(__file__).resolve().parents[2]
PORT = 8799
BASE = f"http://127.0.0.1:{PORT}"
HOSPITAL = "/szpitale/6881197430-09"
QUERY = "Lesko"
TITLE = "Jak mogę znaleźć swój szpital?"
# Na karcie szpitala nagłówek strony i pasek zakładek zostają u góry okna: sekcję przewijamy tuż pod nie.
CARD_TOP = 165
VOICE_CREDIT = "Głos lektora: Wilga (lion-ai), licencja CC BY-NC 4.0"

# Kwestie lektora: zdanie albo para (napis, wymowa). Wymowa słowna tam, gdzie model czytałby inaczej (adres, lata, kwoty).
SITE = ("funduszdanych.pl", "fundusz danych kropka pe el")
NARRATION: dict[str, list[str | tuple[str, str]]] = {
    "intro": [TITLE],
    "home": [
        "Ilu pacjentów leczy szpital w Twojej okolicy?",
        "Ile ma łóżek i ile płaci mu NFZ?",
        (f"Sprawdzisz to na {SITE[0]}.", f"Sprawdzisz to na {SITE[1]}."),
    ],
    "step1": [("Kliknij „Szpitale”.", "Kliknij Szpitale.")],
    "catalog": ["Tu są wszystkie szpitale z umową z NFZ.", "Wpisz swoje miasto. Na przykład Lesko."],
    "map": ["Jest! Szpital w Lesku, w Bieszczadach."],
    "step3": ["Kliknij nazwę i gotowe."],
    "card": ["To karta szpitala.", "Na górze są najważniejsze liczby: hospitalizacje, śmiertelność, łóżka i grupy JGP."],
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
    ],
    "umowa": [
        "Umowa NFZ pokazuje, ile i za co płaci Fundusz.",
        ("W 2025 r. umowy z NFZ były warte prawie 58 mln zł.", "W dwa tysiące dwudziestym piątym roku umowy z NFZ były warte prawie pięćdziesiąt osiem milionów złotych."),
    ],
    "end": ["Tak wygląda karta każdego szpitala z sieci szpitali."],
    "outro": [(f"Znajdź swój szpital na {SITE[0]}/szpitale.", f"Znajdź swój szpital na {SITE[1]}, ukośnik szpitale.")],
}

# Pozycje punktów pierwszego wykresu Plotly na stronie (px okna). Wykres rysuje WebGL (scattergl), więc punktów nie ma w DOM.
PLOTLY_POINTS_JS = """() => {
  const gd = document.querySelector('.js-plotly-plot');
  const xa = gd._fullLayout.xaxis, ya = gd._fullLayout.yaxis, box = gd.getBoundingClientRect();
  const trace = gd.data.find((t) => t.mode === 'markers' && t.x && t.x.length && t.hoverinfo !== 'skip');
  return trace.x.map((x, i) => [box.left + xa._offset + xa.d2p(x), box.top + ya._offset + ya.d2p(trace.y[i])]);
}"""

# Plansze i napisy rysuje przeglądarka na stronie portalu, więc mają kroje i kolory strony (zmienne CSS z globals.css).
ASSET_CSS = """
html, body { background: transparent !important; margin: 0; }
body > * { display: none !important; }
#fd-asset { display: block !important; position: fixed; inset: 0; }
.fd-card { position: absolute; inset: 0; background: var(--color-background-soft); display: flex; flex-direction: column;
  justify-content: center; padding: 0 160px 90px; font-family: var(--font-body), sans-serif; color: var(--color-text); }
.fd-brand { display: flex; align-items: center; gap: 18px; font-family: var(--font-display), sans-serif; font-size: 34px;
  color: var(--color-heading); letter-spacing: -.02em; margin-bottom: 64px; }
.fd-brand .fd-mark { width: 64px; height: 64px; border-radius: 16px; background: var(--color-primary); display: grid; place-items: center; }
.fd-brand .fd-mark svg { width: 38px; height: 38px; color: #fff; }
.fd-eyebrow { font-size: 22px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: var(--color-primary); margin-bottom: 26px; }
.fd-title { font-family: var(--font-display), sans-serif; font-size: 104px; line-height: 1.04; letter-spacing: -.045em;
  color: var(--color-heading); margin: 0 0 36px; max-width: 1450px; font-weight: 400; }
.fd-sub { font-size: 34px; line-height: 1.4; color: var(--color-text-secondary); max-width: 1300px; }
.fd-steps { display: flex; gap: 28px; margin-top: 48px; }
.fd-step { flex: 1; background: #fff; border: 1px solid var(--color-border); border-radius: 18px; padding: 28px 30px; font-size: 28px; line-height: 1.35; }
.fd-step b { display: block; font-family: var(--font-display), sans-serif; font-size: 22px; letter-spacing: .1em; text-transform: uppercase;
  color: var(--color-primary); margin-bottom: 10px; font-weight: 600; }
.fd-url { font-family: var(--font-display), sans-serif; font-size: 46px; color: var(--color-primary); margin-top: 40px; letter-spacing: -.02em; }
.fd-credit { position: absolute; right: 160px; top: 64px; font-size: 18px; color: var(--color-text-tertiary); }
.fd-sub-line { position: absolute; left: 50%; top: 1018px; transform: translate(-50%, -50%); max-width: 1560px; width: max-content;
  background: rgba(28,53,52,.94); color: #fff; border-radius: 14px; padding: 12px 28px 14px; text-align: center;
  font-family: var(--font-body), sans-serif; font-size: 32px; line-height: 1.32; letter-spacing: -.005em; }
"""


async def render_assets(browser, tmp: Path, texts: list[str]) -> tuple[Image.Image, Image.Image, dict[str, Image.Image]]:
    page = await browser.new_page(viewport={"width": OUT_W, "height": OUT_H}, device_scale_factor=1)
    await page.goto(f"{BASE}/o-danych")
    await page.wait_for_load_state("networkidle")
    mark = await page.evaluate("document.querySelector('header a[href=\"/\"] svg')?.outerHTML || ''")
    await page.add_style_tag(content=ASSET_CSS)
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
        f'<div class="fd-card">{brand}<div class="fd-eyebrow">Przewodnik · krok po kroku</div>'
        f'<h1 class="fd-title">{html.escape(TITLE)}</h1>'
        '<div class="fd-sub">Przewodnik po funduszdanych.pl. Przykład: szpital w Lesku.</div></div>', False)
    outro = await shot(
        f'<div class="fd-card"><div class="fd-credit">{html.escape(VOICE_CREDIT)}</div>{brand}'
        '<h1 class="fd-title" style="font-size:84px">Znajdź swój szpital</h1>'
        '<div class="fd-steps">'
        '<div class="fd-step"><b>Krok 1</b>Otwórz „Szpitale” w menu</div>'
        '<div class="fd-step"><b>Krok 2</b>Wpisz miasto, nazwę albo NIP</div>'
        '<div class="fd-step"><b>Krok 3</b>Kliknij nazwę i przejrzyj zakładki</div></div>'
        '<div class="fd-url">funduszdanych.pl/szpitale</div></div>', False)
    captions = {}
    for text in dict.fromkeys(texts):
        captions[text] = await shot(f'<div class="fd-sub-line">{html.escape(text)}</div>', True)
    await page.close()
    return intro, outro, captions


async def tab_overview(r: Recorder, name: str, line: Line, scroll_end: float, focus, heading=None, pad: float = 40) -> None:
    """Zakładka karty w skrócie: klik, szybkie przewinięcie przy pierwszym zdaniu, jedna liczba w powiększeniu przy drugim."""
    await r.zoom_out(dur=0.6, wait=False)
    await r.click(r.page.get_by_role("tab", name=name, exact=True), dur=0.7)
    await r.wait(0.4)
    r.say(line)
    await r.scroll_to(260, dur=0.6)
    await r.move(VIEW_W * 0.72, VIEW_H * 0.62, dur=0.5)
    await r.scroll_to(scroll_end, dur=max(1.6, r.sentence_len(0) - 1.0))
    await r.at(1)
    if heading is not None:
        await r.scroll_into_view(heading, top=CARD_TOP, dur=1.0)
    else:
        await r.scroll_into_view(focus, top=CARD_TOP + 120, dur=1.0)
    await r.zoom_element(focus, pad=pad, dur=0.9, max_scale=1.44, wait=False)
    await r.move_to(focus, dx=0.2, dy=0.55, dur=0.8)
    await r.hold(0.4)


async def scenario(r: Recorder, lines: dict[str, Line]) -> None:
    page = r.page

    # --- Strona główna → menu „Szpitale” (szybko: pytania lektora, najazd na hero i fakty) -----
    await page.goto(f"{BASE}/")
    await page.wait_for_load_state("networkidle")
    await r.start()
    r.say(lines["home"])
    await r.zoom_element(page.locator("h1").first, pad=50, dur=0.9, max_scale=1.44, wait=False)
    await r.move(VIEW_W * 0.30, VIEW_H * 0.40, dur=0.8)
    await r.at(1)
    facts = page.get_by_role("region", name="Informacje o danych")
    await r.zoom_element(facts, pad=30, dur=0.8, max_scale=1.44, wait=False)
    fbox = await facts.bounding_box()
    for k in (0.12, 0.38, 0.62, 0.88):
        await r.move(fbox["x"] + fbox["width"] * k, fbox["y"] + fbox["height"] * 0.5, dur=0.35)
    await r.at(2)
    nav = page.locator("#portal-navigation")
    menu = nav.get_by_role("link", name="Szpitale", exact=True)
    await r.zoom_element(nav, pad=60, dur=0.8, max_scale=1.6, wait=False)
    await r.move_to(menu, dur=0.8)
    await r.hold(0.0)
    r.say(lines["step1"])
    await r.click(pause=0.35)
    await page.wait_for_url("**/szpitale")
    await page.wait_for_load_state("networkidle")

    # --- Katalog szpitali: wyszukiwarka ----------------------------------------------
    search = page.locator('input[type="search"][placeholder^="Nazwa, miasto"]')
    await r.hold(0.0)
    r.say(lines["catalog"])
    await r.zoom_out(dur=0.6, wait=False)
    await r.move(VIEW_W * 0.55, VIEW_H * 0.45, dur=0.6)
    await r.scroll_into_view(search, top=210, dur=0.9)
    await r.zoom_element(search, pad=70, dur=0.7, max_scale=1.44, wait=False)
    await r.move_to(search, dx=0.18, dur=0.7)
    await r.click(pause=0.1)
    await r.at(1)
    await r.wait(r.sentence_len(1) * 0.45)
    await r.type(QUERY, delay=0.11)
    await r.hold(0.0)

    # Mapa wyróżnia znaleziony szpital, lista obok podaje nazwę.
    result = page.get_by_role("link", name=re.compile("ZDROWOTNEJ W LESKU")).filter(visible=True).first
    await r.zoom_out(dur=0.6, wait=False)
    await r.scroll_into_view(page.locator("main svg").filter(visible=True).first, top=95, dur=0.8)
    dbox = await page.locator('main svg circle:not([class*="mapDotOff"])').first.bounding_box()
    r.say(lines["map"])
    await r.zoom_box((dbox["x"] - 170, dbox["y"] - 120, 340 + dbox["width"], 240), pad=0, dur=0.8, max_scale=1.44, wait=False)
    await r.move(dbox["x"] + dbox["width"] / 2, dbox["y"] + dbox["height"] / 2, dur=0.8)
    await r.hold(0.2)
    res_box = await result.bounding_box()
    r.say(lines["step3"])
    await r.zoom_box((res_box["x"] - 30, res_box["y"] - 80, res_box["width"] + 330, res_box["height"] + 130), pad=20, dur=0.8, max_scale=1.44, wait=False)
    await r.move_to(result, dx=0.3, dy=0.3, dur=0.8)
    await r.click(pause=0.15)
    await page.wait_for_url(f"**{HOSPITAL}")
    await page.wait_for_load_state("networkidle")
    await r.hold(0.0)
    await r.zoom_out(dur=0.8)

    # --- Karta szpitala: liczby i zakładki ---------------------------------------------
    r.say(lines["card"])
    head = page.locator("h1").first
    await r.zoom_element(head, pad=60, dur=1.0, max_scale=1.44, wait=False)
    await r.move_to(head, dx=0.6, dy=0.5, dur=0.9)
    await r.at(1)
    kbox = await page.get_by_text("Hospitalizacje 2025", exact=True).first.bounding_box()
    await r.zoom_box((kbox["x"] - 16, kbox["y"] - 16, 460, 210), pad=40, dur=1.0, max_scale=1.44, wait=False)
    for x, y in ((0.0, 0.0), (220, 0.0), (0.0, 104), (220, 104)):
        await r.move(kbox["x"] + 60 + x, kbox["y"] + 30 + y, dur=0.45)
        await r.wait(0.3)
    await r.hold(0.1)
    await r.zoom_out(dur=0.7, wait=False)
    tbox = await page.get_by_role("tab", name="Działalność", exact=True).bounding_box()
    r.say(lines["tabs"])
    await r.zoom_box((tbox["x"] - 10, tbox["y"] - 20, 1260, tbox["height"] + 40), pad=30, dur=0.9, max_scale=1.44, wait=False)
    for name in ("Działalność", "Struktura", "Finanse", "Umowa NFZ"):
        await r.move_to(page.get_by_role("tab", name=name, exact=True), dur=0.45)
        await r.wait(0.2)
    await r.hold(0.1)

    # --- Zakładki: każda w skrócie -------------------------------------------------------
    # Działalność (otwarta): szybkie przewinięcie, potem wykres lat z dymkiem przy spadku w ostatnim roku.
    await r.zoom_out(dur=0.6, wait=False)
    r.say(lines["dzial"])
    await r.move(VIEW_W * 0.72, VIEW_H * 0.62, dur=0.6)
    await r.scroll_to(1700, dur=max(1.6, r.sentence_len(0) - 0.6))
    await r.at(1)
    ile = page.locator("h2", has_text="Ile?").first
    await r.scroll_into_view(ile, top=CARD_TOP, dur=1.0)
    box = await ile.bounding_box()
    await r.zoom_box((box["x"] + 620, box["y"] + 60, 640, 360), pad=20, dur=0.9, max_scale=1.44, wait=False)
    points = await page.evaluate(PLOTLY_POINTS_JS)
    await r.move(*points[-2], dur=0.8)
    await r.wait(0.6)
    await r.move(*points[-1], dur=0.5)
    await r.hold(0.4)

    await tab_overview(r, "Struktura", lines["struktura"], 700,
                       page.get_by_text("Leczenie szpitalne", exact=True).first.locator("xpath=.."),
                       page.locator("h2", has_text="Z czego składa się szpital?").first, pad=30)
    await tab_overview(r, "Finanse", lines["finanse"], 2500,
                       page.get_by_text("Koszty przekroczyły przychody", exact=False).first,
                       page.locator("h2", has_text="Czy szpital pokrywa koszty?").first, pad=30)
    await tab_overview(r, "Umowa NFZ", lines["umowa"], 2600,
                       page.get_by_text("Umowy z NFZ 2025", exact=True).first.locator("xpath=.."),
                       page.locator("h2", has_text="Ile NFZ płaci szpitalowi?").first, pad=40)

    # --- Powrót na górę ---------------------------------------------------------------
    await r.zoom_out(dur=0.7, wait=False)
    r.say(lines["end"])
    await r.scroll_to(0, dur=1.6)
    await r.move(VIEW_W * 0.5, VIEW_H * 0.35, dur=0.9)
    await r.stop()


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=ROOT / "data_exports" / "wideo" / "jak-znalezc-swoj-szpital.mp4")
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--voice", default="jerzy", help="głos Wilgi: dorota, marta, zosia, nela, tomasz, kuba, jerzy")
    parser.add_argument("--speed", type=float, default=1.0, help="tempo lektora (1.0 = jak model)")
    parser.add_argument("--keep-frames", action="store_true", help="zostaw klatki nagrania (katalog obok pliku wyjściowego)")
    args = parser.parse_args()
    if not (args.dist / "szpitale.html").is_file():
        raise SystemExit(f"Brak zbudowanej strony w {args.dist}: uruchom `npm run build`.")
    frame_dir = args.out.with_name(args.out.stem + "-klatki")

    narrator = Narrator(voice=args.voice, speed=args.speed)
    lines = {key: narrator.line(*sentences) for key, sentences in NARRATION.items()}
    print(f"Lektor ({args.voice}): {sum(line.duration for line in lines.values()):.1f} s mowy.")

    serve_dist(args.dist, PORT)
    async with async_playwright() as p:
        # Bez tej flagi screencast oddaje klatki w px CSS, mimo `device_scale_factor`.
        browser = await p.chromium.launch(args=[f"--force-device-scale-factor={DSF}"])
        context = await browser.new_context(viewport={"width": VIEW_W, "height": VIEW_H}, device_scale_factor=DSF, locale="pl-PL")
        await context.add_init_script(rec_mod.CURSOR_JS)
        page = await context.new_page()
        r = Recorder(page=page, frame_dir=frame_dir)
        await scenario(r, lines)
        print(f"Nagranie: {r.t_end - r.t_start:.1f} s, {len(r.frames)} klatek.")
        texts = [text for line in lines.values() for _, _, text in line.sentences]
        intro, outro, captions = await render_assets(browser, frame_dir, texts)
        await browser.close()
    compose(r, args.out, intro, outro, captions, lines["intro"], lines["outro"])
    if not args.keep_frames:
        shutil.rmtree(frame_dir, ignore_errors=True)
    print(f"Film: {args.out}\nNapisy: {args.out.with_suffix('.srt')}")


if __name__ == "__main__":
    asyncio.run(main())
