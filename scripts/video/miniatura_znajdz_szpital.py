"""Miniatura filmu „Jak mogę znaleźć swój szpital?” na YouTube (1280×720 PNG).

Zrzut karty szpitala w Lesku robi przeglądarka ze zbudowanej strony (`dist/`). Planszę rysuje ta sama strona,
więc miniatura ma kroje i kolory portalu (zmienne CSS z globals.css).

    python3 scripts/video/miniatura_znajdz_szpital.py   # → filmy/jak-znalezc-swoj-szpital-miniatura.png
"""

from __future__ import annotations

import argparse
import asyncio
import base64
from pathlib import Path

from playwright.async_api import async_playwright

from intro_znajdz_szpital import BASE, HOSPITAL, PORT, QUERY, ROOT, video_dir
from recorder import serve_dist

W, H = 1280, 720

THUMB_CSS = """
html, body { margin: 0; }
body > * { display: none !important; }
#fd-thumb { display: block !important; position: fixed; inset: 0; overflow: hidden; font-family: var(--font-body), sans-serif;
  background: radial-gradient(circle at 78% 30%, #fff 0, var(--color-background-soft) 62%); }
.t-left { position: absolute; left: 64px; top: 0; bottom: 0; width: 600px; display: flex; flex-direction: column; justify-content: center; }
.t-brand { display: flex; align-items: center; gap: 14px; font-family: var(--font-display), sans-serif; font-size: 30px;
  color: var(--color-heading); letter-spacing: -.02em; margin-bottom: 34px; }
.t-mark { width: 54px; height: 54px; border-radius: 14px; background: var(--color-primary); display: grid; place-items: center; }
.t-mark svg { width: 32px; height: 32px; color: #fff; }
.t-title { font-family: var(--font-display), sans-serif; font-weight: 400; font-size: 104px; line-height: .98; letter-spacing: -.05em;
  color: var(--color-heading); margin: 0; }
.t-title em { font-style: normal; color: var(--color-primary); }
.t-sub { margin-top: 30px; font-size: 30px; text-wrap: balance; line-height: 1.25; color: var(--color-text-secondary); font-weight: 500; }
.t-shot { position: absolute; left: 680px; top: 150px; width: 700px; border-radius: 18px; overflow: hidden; background: #fff;
  box-shadow: 0 30px 70px rgba(28,53,52,.28), 0 0 0 1px rgba(28,53,52,.08); transform: rotate(-2.5deg); }
.t-shot img { display: block; width: 100%; }
.t-search { position: absolute; left: 630px; top: 84px; display: flex; align-items: center; gap: 16px; padding: 18px 30px 18px 24px;
  background: #fff; border-radius: 999px; font-size: 44px; font-weight: 600; color: var(--color-heading);
  box-shadow: 0 16px 40px rgba(28,53,52,.25), 0 0 0 3px var(--color-primary); transform: rotate(-2.5deg); }
.t-search svg { width: 40px; height: 40px; color: var(--color-primary); }
.t-search i { display: inline-block; width: 3px; height: 44px; background: var(--color-primary); margin-left: -8px; }
"""

SEARCH_ICON = ('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">'
               '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>')


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", type=Path, help="plik PNG (domyślnie filmy/jak-znalezc-swoj-szpital-miniatura.png)")
    parser.add_argument("--dist", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    out = args.out or video_dir() / "jak-znalezc-swoj-szpital-miniatura.png"
    if not (args.dist / "szpitale.html").is_file():
        raise SystemExit(f"Brak zbudowanej strony w {args.dist}: uruchom `npm run build`.")
    out.parent.mkdir(parents=True, exist_ok=True)

    serve_dist(args.dist, PORT)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        # Karta szpitala: nagłówek z nazwą, liczby i początek wykresu (jasny motyw).
        card = await browser.new_page(viewport={"width": 1440, "height": 900}, device_scale_factor=2, color_scheme="light")
        await card.goto(f"{BASE}{HOSPITAL}")
        await card.wait_for_load_state("networkidle")
        await card.wait_for_timeout(800)
        shot = await card.screenshot(clip={"x": 40, "y": 90, "width": 1120, "height": 700})
        await card.close()

        page = await browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1, color_scheme="light")
        await page.goto(f"{BASE}/o-danych")
        await page.wait_for_load_state("networkidle")
        mark = await page.evaluate("document.querySelector('header a[href=\"/\"] svg')?.outerHTML || ''")
        await page.add_style_tag(content=THUMB_CSS)
        img = "data:image/png;base64," + base64.b64encode(shot).decode()
        await page.evaluate("(h) => document.body.insertAdjacentHTML('beforeend', h)", f"""
<div id="fd-thumb">
  <div class="t-shot"><img src="{img}" alt=""></div>
  <div class="t-search">{SEARCH_ICON}{QUERY}<i></i></div>
  <div class="t-left">
    <div class="t-brand"><span class="t-mark">{mark}</span>funduszdanych.pl</div>
    <h1 class="t-title">Jak znaleźć <em>swój szpital?</em></h1>
    <div class="t-sub">Liczby, finanse i umowa NFZ<br>szpitala w Twojej okolicy</div>
  </div>
</div>""")
        await page.evaluate("document.fonts.ready")
        await page.wait_for_timeout(300)
        await page.screenshot(path=str(out))
        await browser.close()
    print(f"Miniatura: {out}")


if __name__ == "__main__":
    asyncio.run(main())
