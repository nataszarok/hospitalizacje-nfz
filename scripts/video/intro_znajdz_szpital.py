#!/usr/bin/env python3
"""Film-przewodnik „Jak mogę znaleźć swój szpital?” — od katalogu szpitali do karty szpitala (przykład: SP ZOZ w Lesku).

Wymaga zbudowanej strony (`npm run build` → `dist/`), Pythona z `playwright` (Chromium) i `Pillow`; ffmpeg z systemu
albo z `imageio-ffmpeg`. Skrypt sam uruchamia lokalny serwer `dist/`.

    python3 scripts/video/intro_znajdz_szpital.py              # → data_exports/wideo/jak-znalezc-swoj-szpital.mp4
    python3 scripts/video/intro_znajdz_szpital.py --out film.mp4 --keep-frames

Scenariusz: strona główna → menu „Szpitale” → wyszukiwarka katalogu („Lesko”) → karta szpitala → przegląd zakładek
Działalność, Struktura, Finanse, Umowa NFZ. Mechanika nagrania (kursor, powiększenia, napisy, składanie): `recorder.py`.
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
from recorder import DSF, OUT_H, OUT_W, VIEW_H, VIEW_W, Recorder, compose, serve_dist

ROOT = Path(__file__).resolve().parents[2]
PORT = 8799
BASE = f"http://127.0.0.1:{PORT}"
HOSPITAL = "/szpitale/6881197430-09"
QUERY = "Lesko"
TITLE = "Jak mogę znaleźć swój szpital?"
# Na karcie szpitala nagłówek strony i pasek zakładek zostają u góry okna: sekcję przewijamy tuż pod nie.
CARD_TOP = 165

# Pozycje punktów pierwszego wykresu Plotly na stronie (px okna): ślad z markerami i dymkiem.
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
  justify-content: center; padding: 0 160px; font-family: var(--font-body), sans-serif; color: var(--color-text); }
.fd-card::after { content: ""; position: absolute; left: 160px; right: 160px; bottom: 120px; height: 2px; background: var(--color-border); }
.fd-brand { display: flex; align-items: center; gap: 18px; font-family: var(--font-display), sans-serif; font-size: 34px;
  color: var(--color-heading); letter-spacing: -.02em; margin-bottom: 70px; }
.fd-brand .fd-mark { width: 64px; height: 64px; border-radius: 16px; background: var(--color-primary); display: grid; place-items: center; }
.fd-brand .fd-mark svg { width: 38px; height: 38px; color: #fff; }
.fd-eyebrow { font-size: 22px; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; color: var(--color-primary); margin-bottom: 26px; }
.fd-title { font-family: var(--font-display), sans-serif; font-size: 104px; line-height: 1.04; letter-spacing: -.045em;
  color: var(--color-heading); margin: 0 0 36px; max-width: 1450px; }
.fd-sub { font-size: 34px; line-height: 1.4; color: var(--color-text-secondary); max-width: 1300px; }
.fd-steps { display: flex; gap: 28px; margin-top: 56px; }
.fd-step { flex: 1; background: #fff; border: 1px solid var(--color-border); border-radius: 18px; padding: 28px 30px; font-size: 28px; line-height: 1.35; }
.fd-step b { display: block; font-family: var(--font-display), sans-serif; font-size: 22px; letter-spacing: .1em; text-transform: uppercase;
  color: var(--color-primary); margin-bottom: 10px; font-weight: 600; }
.fd-url { font-family: var(--font-display), sans-serif; font-size: 46px; color: var(--color-primary); margin-top: 8px; letter-spacing: -.02em; }
.fd-cap { position: absolute; left: 50%; bottom: 54px; transform: translateX(-50%); max-width: 1380px; width: max-content;
  background: rgba(28,53,52,.94); color: #fff; border-radius: 18px; padding: 22px 34px 24px; box-shadow: 0 10px 34px rgba(0,0,0,.28);
  font-family: var(--font-body), sans-serif; }
.fd-cap h3 { margin: 0; font-family: var(--font-display), sans-serif; font-weight: 500; font-size: 38px; letter-spacing: -.02em; line-height: 1.2; color: #fff; }
.fd-cap h3 em { font-style: normal; color: #8fd6c9; }
.fd-cap p { margin: 8px 0 0; font-size: 26px; line-height: 1.4; color: #d4e6e2; }
"""


async def render_assets(browser, captions: list[rec_mod.Caption]) -> tuple[Image.Image, Image.Image, dict[int, Image.Image]]:
    page = await browser.new_page(viewport={"width": OUT_W, "height": OUT_H}, device_scale_factor=1)
    await page.goto(f"{BASE}/o-danych")
    await page.wait_for_load_state("networkidle")
    mark = await page.evaluate("document.querySelector('header a[href=\"/\"] svg')?.outerHTML || ''")
    await page.add_style_tag(content=ASSET_CSS)
    await page.evaluate("document.body.insertAdjacentHTML('beforeend', '<div id=\"fd-asset\"></div>')")

    async def shot(inner: str, transparent: bool) -> Image.Image:
        await page.evaluate("(h) => { document.getElementById('fd-asset').innerHTML = h; }", inner)
        await page.evaluate("document.fonts.ready")
        path = Path(rec_mod_tmp) / "asset.png"
        await page.screenshot(path=str(path), omit_background=transparent)
        return Image.open(path).copy()

    brand = f'<div class="fd-brand"><span class="fd-mark">{mark}</span>funduszdanych.pl</div>'
    intro = await shot(
        f'<div class="fd-card">{brand}<div class="fd-eyebrow">Przewodnik · krok po kroku</div>'
        f'<h1 class="fd-title">{html.escape(TITLE)}</h1>'
        '<div class="fd-sub">Od katalogu szpitali, przez wyszukiwarkę, do karty szpitala. Przykład: szpital w Lesku.</div></div>', False)
    outro = await shot(
        f'<div class="fd-card">{brand}<h1 class="fd-title" style="font-size:84px">Znajdź swój szpital</h1>'
        '<div class="fd-steps">'
        '<div class="fd-step"><b>Krok 1</b>Otwórz „Szpitale” w menu</div>'
        '<div class="fd-step"><b>Krok 2</b>Wpisz miasto, nazwę albo NIP</div>'
        '<div class="fd-step"><b>Krok 3</b>Kliknij nazwę i przejrzyj zakładki</div></div>'
        '<div class="fd-sub" style="margin-top:56px">Wszystkie liczby pochodzą z otwartych danych NFZ i rejestrów publicznych.</div>'
        '<div class="fd-url">funduszdanych.pl/szpitale</div></div>', False)
    rendered: dict[int, Image.Image] = {}
    for i, cap in enumerate(captions):
        title = html.escape(cap.title)
        # „Krok 2.” na początku napisu w kolorze marki.
        title = re.sub(r"^(Krok \d+\.)", r"<em>\1</em>", title)
        body = f"<p>{html.escape(cap.text)}</p>" if cap.text else ""
        rendered[i] = await shot(f'<div class="fd-cap"><h3>{title}</h3>{body}</div>', True)
    await page.close()
    return intro, outro, rendered


rec_mod_tmp = ""


async def scenario(r: Recorder) -> None:
    page = r.page

    # --- Strona główna → menu „Szpitale” --------------------------------------
    await page.goto(f"{BASE}/")
    await page.wait_for_load_state("networkidle")
    await r.start()
    await r.wait(0.8)
    r.caption("funduszdanych.pl", "Portal o publicznej ochronie zdrowia, oparty na otwartych danych NFZ")
    await r.move(VIEW_W * 0.42, VIEW_H * 0.48)
    await r.wait(1.6)
    nav = page.locator("#portal-navigation")
    menu = nav.get_by_role("link", name="Szpitale", exact=True)
    r.caption("Krok 1. Otwórz „Szpitale” w menu", "Katalog wszystkich szpitali z umową NFZ")
    await r.zoom_element(nav, pad=60, dur=1.1, max_scale=1.9, wait=False)
    await r.move_to(menu, dur=1.1)
    await r.wait(1.0)
    await r.click()
    await page.wait_for_url("**/szpitale")
    await page.wait_for_load_state("networkidle")
    await r.wait(0.4)
    await r.zoom_out(dur=1.0)

    # --- Katalog szpitali ---------------------------------------------------------
    r.caption("Katalog szpitali", "Dla każdego: hospitalizacje, śmiertelność, łóżka i miejsce w sieci szpitali (PSZ)")
    await r.move(VIEW_W * 0.35, VIEW_H * 0.30)
    await r.wait(1.2)
    for dx in (0.2, 0.42, 0.62, 0.82):
        await r.move(VIEW_W * dx, VIEW_H * 0.49, dur=0.6)
        await r.wait(0.35)
    search = page.locator('input[type="search"][placeholder^="Nazwa, miasto"]')
    await r.scroll_into_view(search, top=210, dur=1.4)
    r.caption("Krok 2. Wpisz miasto w wyszukiwarkę", "Działa też nazwa szpitala albo NIP")
    await r.zoom_element(search, pad=70, dur=1.0, max_scale=1.8, wait=False)
    await r.move_to(search, dx=0.18, dur=1.0)
    await r.click()
    await r.wait(0.5)
    await r.type(QUERY, delay=0.2)
    await r.wait(1.0)
    await r.zoom_out(dur=0.9)

    # Mapa wyróżnia znaleziony szpital, lista obok podaje nazwę.
    result = page.get_by_role("link", name=re.compile("ZDROWOTNEJ W LESKU")).filter(visible=True).first
    map_svg = page.locator("main svg").filter(visible=True).first
    await r.scroll_into_view(map_svg, top=95, dur=1.4)
    dot = page.locator('main svg circle:not([class*="mapDotOff"])').first
    dbox = await dot.bounding_box()
    r.caption("Szpital pojawia się na mapie", "Lesko leży w Bieszczadach, w województwie podkarpackim")
    await r.zoom_box((dbox["x"] - 170, dbox["y"] - 120, 340 + dbox["width"], 240), pad=0, dur=1.3, max_scale=1.9, wait=False)
    await r.move(dbox["x"] + dbox["width"] / 2, dbox["y"] + dbox["height"] / 2, dur=1.2)
    await r.wait(2.0)
    await r.zoom_out(dur=0.9, wait=False)
    res_box = await result.bounding_box()
    r.caption("Krok 3. Kliknij nazwę szpitala", "Lista obok mapy pokazuje znalezione szpitale. Nazwa prowadzi do karty")
    await r.zoom_box((res_box["x"] - 30, res_box["y"] - 80, res_box["width"] + 330, res_box["height"] + 130), pad=20, dur=1.2, max_scale=1.8, wait=False)
    await r.move_to(result, dx=0.3, dy=0.3, dur=1.3)
    await r.wait(1.2)
    await r.click()
    await page.wait_for_url(f"**{HOSPITAL}")
    await page.wait_for_load_state("networkidle")
    await r.wait(0.3)
    await r.zoom_out(dur=1.0)

    # --- Karta szpitala: nagłówek i zakładki ----------------------------------------
    r.caption("Karta szpitala", "Nazwa, miejscowość, poziom w sieci szpitali i najważniejsze liczby")
    head = page.locator("h1").first
    await r.zoom_element(head, pad=60, dur=1.1, max_scale=1.7, wait=False)
    await r.move_to(head, dx=0.6, dy=0.5, dur=1.0)
    await r.wait(1.6)
    kpis = page.get_by_text("Hospitalizacje 2025", exact=True).first
    kbox = await kpis.bounding_box()
    tiles_box = (kbox["x"] - 16, kbox["y"] - 16, 460, 210)
    await r.zoom_box(tiles_box, pad=40, dur=1.1, max_scale=1.9)
    for x, y in ((0.0, 0.0), (220, 0.0), (0.0, 104), (220, 104)):
        await r.move(kbox["x"] + 60 + x, kbox["y"] + 30 + y, dur=0.55)
        await r.wait(0.45)
    await r.zoom_out(dur=0.9)
    tabs = page.get_by_role("tab", name="Działalność", exact=True)
    tbox = await tabs.bounding_box()
    r.caption("Cztery zakładki", "Działalność · Struktura · Finanse · Umowa NFZ. Rok wybierzesz po prawej")
    await r.zoom_box((tbox["x"] - 10, tbox["y"] - 20, 1260, tbox["height"] + 40), pad=30, dur=1.0, max_scale=1.6, wait=False)
    for name in ("Działalność", "Struktura", "Finanse", "Umowa NFZ"):
        await r.move_to(page.get_by_role("tab", name=name, exact=True), dur=0.55)
        await r.wait(0.35)
    await r.move(tbox["x"] + 1190, tbox["y"] + tbox["height"] / 2, dur=0.9)
    await r.wait(1.0)
    await r.zoom_out(dur=0.9)

    # --- Działalność -----------------------------------------------------------------
    r.caption("Działalność: ile leczy szpital", "Hospitalizacje w latach; przełącz na śmiertelność albo przyjęcia nagłe")
    ile = page.locator("h2", has_text="Ile?").first
    await r.scroll_into_view(ile, top=CARD_TOP, dur=1.3)
    box = await ile.bounding_box()
    await r.zoom_box((box["x"], box["y"], 1240, 430), pad=20, dur=1.0, max_scale=1.4, wait=False)
    # Najazd kursorem na kolejne punkty wykresu: dymki z liczbami. Wykres rysuje WebGL (scattergl),
    # więc punktów nie ma w DOM — pozycje liczymy z osi Plotly.
    for x, y in await page.evaluate(PLOTLY_POINTS_JS):
        await r.move(x, y, dur=0.4)
        await r.wait(0.4)
    await r.wait(0.6)
    await r.zoom_out(dur=0.8)
    co = page.locator("h2", has_text="Co leczy?").first
    r.caption("Co leczy?", "Udział sekcji JGP w hospitalizacjach: pierwszy i ostatni rok")
    await r.scroll_into_view(co, top=CARD_TOP, dur=1.2)
    cbox = await co.bounding_box()
    await r.move(cbox["x"] + 400, cbox["y"] + 190, dur=0.8)
    await r.move(cbox["x"] + 760, cbox["y"] + 190, dur=0.8)
    await r.wait(0.8)
    za = page.locator("h2", has_text="Za ile leczy?").first
    r.caption("Za ile leczy?", "Grupy JGP: liczba hospitalizacji, kwota NFZ, miejsce w Polsce i zmiana w latach")
    await r.scroll_into_view(za, top=CARD_TOP, dur=1.3)
    zbox = await za.bounding_box()
    await r.zoom_box((zbox["x"], zbox["y"] + 30, 1240, 330), pad=20, dur=1.1, max_scale=1.6, wait=False)
    for i in range(4):
        await r.move(zbox["x"] + 260, zbox["y"] + 170 + i * 50, dur=0.45)
        await r.wait(0.35)
    await r.wait(0.6)
    await r.zoom_out(dur=0.8)
    dl = page.locator("h2", has_text="Jak długo leżą?").first
    r.caption("Jak długo leżą pacjenci?", "Długość pobytu w kolejnych latach")
    await r.scroll_into_view(dl, top=CARD_TOP, dur=1.3)
    dbox = await dl.bounding_box()
    await r.zoom_box((dbox["x"], dbox["y"], 470, 420), pad=30, dur=1.0, max_scale=1.8, wait=False)
    await r.move(dbox["x"] + 200, dbox["y"] + 320, dur=0.8)
    await r.move(dbox["x"] + 300, dbox["y"] + 380, dur=0.6)
    await r.wait(1.2)
    await r.zoom_out(dur=0.8)

    # --- Struktura -----------------------------------------------------------------
    await r.scroll_to(0, dur=1.3)
    r.caption("Struktura: z czego składa się szpital", "Łóżka, oddziały, budynki i poradnie z rejestru RPWDL")
    await r.click(page.get_by_role("tab", name="Struktura", exact=True), dur=1.0)
    await r.wait(1.2)
    sk = page.locator("h2", has_text="Z czego składa się szpital?").first
    await r.scroll_into_view(sk, top=CARD_TOP, dur=1.1)
    sbox = await sk.bounding_box()
    await r.zoom_box((sbox["x"], sbox["y"], 1240, 200), pad=30, dur=1.0, max_scale=1.5, wait=False)
    for i in range(4):
        await r.move(sbox["x"] + 130 + i * 300, sbox["y"] + 120, dur=0.5)
        await r.wait(0.4)
    await r.zoom_out(dur=0.8)
    bud = page.locator("h2", has_text="Budynki i oddziały").first
    r.caption("Budynki i oddziały", "Każdy prostokąt to oddział; jego wielkość odpowiada liczbie łóżek")
    await r.scroll_into_view(bud, top=CARD_TOP, dur=1.2)
    bbox = await bud.bounding_box()
    await r.zoom_box((bbox["x"], bbox["y"] + 40, 960, 260), pad=30, dur=1.0, max_scale=1.6, wait=False)
    for i in range(5):
        await r.move(bbox["x"] + 60 + i * 190, bbox["y"] + 200, dur=0.5)
        await r.wait(0.5)
    await r.zoom_out(dur=0.8)
    find = page.locator('input[placeholder^="Czy jest"]')
    r.caption("Czy jest tu oddział, którego szukam?", "Wpisz nazwę oddziału albo poradni")
    await r.scroll_into_view(find, top=330, dur=1.1)
    await r.zoom_element(find, pad=150, dur=1.0, max_scale=1.6, wait=False)
    await r.click(find, dx=0.3, dur=0.9)
    await r.type("pediatr", delay=0.17)
    await r.wait(1.0)
    await r.zoom_out(dur=0.8)
    await r.move(VIEW_W * 0.6, VIEW_H * 0.7, dur=0.8)
    await r.wait(1.8)

    # --- Finanse ---------------------------------------------------------------------
    await r.scroll_to(0, dur=1.2)
    r.caption("Finanse: czy szpital pokrywa koszty?", "Wynik, koszty i zobowiązania ze sprawozdań finansowych w KRS")
    await r.click(page.get_by_role("tab", name="Finanse", exact=True), dur=1.0)
    await r.wait(1.2)
    f1 = page.locator("h2", has_text="Czy szpital pokrywa koszty?").first
    await r.scroll_into_view(f1, top=CARD_TOP, dur=1.1)
    fbox = await f1.bounding_box()
    await r.zoom_box((fbox["x"], fbox["y"], 1240, 80), pad=20, dur=1.0, max_scale=1.8)
    await r.wait(1.2)
    await r.zoom_out(dur=0.8)
    for i in range(4):
        await r.move(fbox["x"] + 160 + i * 167, fbox["y"] + 260, dur=0.45)
        await r.wait(0.35)
    f2 = page.locator("h2", has_text="Na co szpital wydaje pieniądze?").first
    r.caption("Na co szpital wydaje pieniądze?", "Koszty według rodzaju: wynagrodzenia, usługi obce, materiały…")
    await r.scroll_into_view(f2, top=CARD_TOP, dur=1.3)
    f2box = await f2.bounding_box()
    await r.move(f2box["x"] + 300, f2box["y"] + 250, dur=0.8)
    await r.wait(0.8)
    await r.move(f2box["x"] + 780, f2box["y"] + 200, dur=0.7)
    await r.wait(1.0)
    f3 = page.locator("h2", has_text="Ile szpital jest winien?").first
    r.caption("Ile szpital jest winien?", "Zobowiązania, fundusz własny i płynność")
    await r.scroll_into_view(f3, top=CARD_TOP, dur=1.4)
    f3box = await f3.bounding_box()
    await r.zoom_box((f3box["x"], f3box["y"] + 30, 1240, 170), pad=25, dur=1.0, max_scale=1.6, wait=False)
    for i in range(4):
        await r.move(f3box["x"] + 100 + i * 310, f3box["y"] + 140, dur=0.5)
        await r.wait(0.45)
    await r.zoom_out(dur=0.8)
    f4 = page.locator("h2", has_text="Jak wypada na tle innych szpitali?").first
    r.caption("Jak wypada na tle innych szpitali?", "Czerwona linia to ten szpital, krzywa — wszystkie szpitale sieci")
    await r.scroll_into_view(f4, top=CARD_TOP, dur=1.4)
    f4box = await f4.bounding_box()
    await r.zoom_box((f4box["x"], f4box["y"] + 130, 620, 270), pad=20, dur=1.1, max_scale=1.8, wait=False)
    # Etykieta „ten szpital”, potem kursor nad wykres: dymek pokazuje najbliższy szpital z próby, nie ten.
    marker = page.get_by_text("ten szpital", exact=False).filter(visible=True).first
    await r.move_to(marker, dur=0.9)
    mbox = await marker.bounding_box()
    await r.move(mbox["x"] + mbox["width"] / 2, mbox["y"] - 26, dur=0.4)
    await r.wait(1.6)
    await r.zoom_out(dur=0.8)

    # --- Umowa NFZ -------------------------------------------------------------------
    await r.scroll_to(0, dur=1.4)
    r.caption("Umowa NFZ: ile i za co płaci NFZ", "Ryczałt sieci szpitali, świadczenia za wykonanie i pozostałe pozycje umowy")
    await r.click(page.get_by_role("tab", name="Umowa NFZ", exact=True), dur=1.0)
    await r.wait(1.2)
    u1 = page.locator("h2", has_text="Ile NFZ płaci szpitalowi?").first
    await r.scroll_into_view(u1, top=CARD_TOP, dur=1.4)
    u1box = await u1.bounding_box()
    await r.zoom_box((u1box["x"], u1box["y"] + 120, 1240, 380), pad=15, dur=1.0, max_scale=1.4, wait=False)
    for i in range(9):
        await r.move(u1box["x"] + 135 + i * 127, u1box["y"] + 400, dur=0.32)
        await r.wait(0.22)
    await r.wait(0.6)
    await r.zoom_out(dur=0.8)
    u2 = page.locator("h2", has_text="Za co płaci NFZ?").first
    r.caption("Za co płaci NFZ?", "Pozycje umowy: plan, rozliczenie i zmiany od 2017 r.")
    await r.scroll_into_view(u2, top=CARD_TOP, dur=1.3)
    u2box = await u2.bounding_box()
    await r.zoom_box((u2box["x"], u2box["y"] + 150, 1240, 300), pad=15, dur=1.0, max_scale=1.5, wait=False)
    for i in range(5):
        await r.move(u2box["x"] + 200, u2box["y"] + 200 + i * 52, dur=0.45)
        await r.wait(0.3)
    await r.zoom_out(dur=0.8)
    u3 = page.locator("h2", has_text="Jak NFZ płaci za oddziały?").first
    r.caption("Jak NFZ płaci za oddziały?", "Ryczałt czy osobna kwota za wykonanie — oddział po oddziale")
    await r.scroll_into_view(u3, top=CARD_TOP, dur=1.6)
    u3box = await u3.bounding_box()
    await r.move(u3box["x"] + 300, u3box["y"] + 200, dur=0.8)
    await r.move(u3box["x"] + 820, u3box["y"] + 260, dur=0.8)
    await r.wait(1.4)

    # --- Powrót na górę ---------------------------------------------------------------
    r.caption("Tak wygląda karta każdego szpitala z sieci PSZ", "Znajdź swój: funduszdanych.pl/szpitale")
    await r.scroll_to(0, dur=1.8)
    await r.move(VIEW_W * 0.5, VIEW_H * 0.35, dur=1.0)
    await r.wait(2.4)
    await r.stop()


async def main() -> None:
    global rec_mod_tmp
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, default=ROOT / "data_exports" / "wideo" / "jak-znalezc-swoj-szpital.mp4")
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    parser.add_argument("--keep-frames", action="store_true", help="zostaw klatki nagrania (katalog obok pliku wyjściowego)")
    args = parser.parse_args()
    if not (args.dist / "szpitale.html").is_file():
        raise SystemExit(f"Brak zbudowanej strony w {args.dist}: uruchom `npm run build`.")
    frame_dir = args.out.with_suffix("").with_name(args.out.stem + "-klatki")
    rec_mod_tmp = str(frame_dir)
    serve_dist(args.dist, PORT)
    async with async_playwright() as p:
        # Bez tej flagi screencast oddaje klatki w px CSS, mimo `device_scale_factor`.
        browser = await p.chromium.launch(args=[f"--force-device-scale-factor={DSF}"])
        context = await browser.new_context(viewport={"width": VIEW_W, "height": VIEW_H}, device_scale_factor=DSF, locale="pl-PL")
        await context.add_init_script(rec_mod.CURSOR_JS)
        page = await context.new_page()
        r = Recorder(page=page, frame_dir=frame_dir)
        await scenario(r)
        print(f"Nagranie: {r.t_end - r.t_start:.1f} s, {len(r.frames)} klatek, {len(r.captions)} napisów.")
        intro, outro, captions = await render_assets(browser, r.captions)
        await browser.close()
    compose(r, args.out, intro, outro, captions)
    if not args.keep_frames:
        shutil.rmtree(frame_dir, ignore_errors=True)
    print(f"Film: {args.out}")


if __name__ == "__main__":
    asyncio.run(main())
