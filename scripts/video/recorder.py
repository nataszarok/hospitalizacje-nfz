"""Nagrywanie filmów-przewodników po portalu: przeglądarka z kursorem, płynne przewijanie, powiększenia i napisy.

Jak to działa:
1. Playwright (Chromium bez okna) otwiera zbudowaną stronę (`dist/`, serwer lokalny).
2. CDP `Page.startScreencast` zapisuje klatki JPEG z czasem (klatka tylko po zmianie obrazu).
3. Skrypt scenariusza rusza myszą, przewija i klika; zapisuje na osi czasu powiększenia i napisy.
4. `compose()` składa film: plansze tytułowe, kadrowanie (powiększenie z wygładzeniem), napisy → ffmpeg (H.264).

Kursor rysuje nakładka w stronie (`CURSOR_JS`), bo screencast nie pokazuje systemowego kursora.
Powiększenie liczymy przy składaniu, nie w stronie: układ strony się nie zmienia, a obraz ma zapas rozdzielczości (DSF).
"""

from __future__ import annotations

import asyncio
import base64
import math
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image

# Okno przeglądarki w px CSS i gęstość pikseli. Klatki mają VIEW × DSF, więc powiększenie do ok. 1,5× nie traci ostrości.
VIEW_W, VIEW_H, DSF = 1600, 900, 1.5
OUT_W, OUT_H, FPS = 1920, 1080, 30


def ffmpeg_exe() -> str:
    """ffmpeg z systemu albo z pakietu imageio-ffmpeg."""
    import shutil

    found = shutil.which("ffmpeg")
    if found:
        return found
    import imageio_ffmpeg  # type: ignore

    return imageio_ffmpeg.get_ffmpeg_exe()


def serve_dist(root: Path, port: int) -> None:
    """Serwer `dist/` w tle, z adresami jak na Cloudflare Pages: `/szpitale` → `szpitale.html`."""
    import functools
    import http.server
    import threading

    class Handler(http.server.SimpleHTTPRequestHandler):
        def translate_path(self, path: str) -> str:
            local = Path(super().translate_path(path))
            html = local.with_name(local.name + ".html")
            if not local.suffix and html.is_file():
                return str(html)
            return str(local)

        def log_message(self, *args) -> None:
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Handler, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()


def ease(p: float) -> float:
    """Wygładzenie ruchu (cubic in-out)."""
    p = min(1.0, max(0.0, p))
    return 4 * p * p * p if p < 0.5 else 1 - (-2 * p + 2) ** 3 / 2


# Nakładka kursora: strzałka i fala przy kliknięciu. Pozycja w sessionStorage, żeby kursor nie skakał po przejściu na inną stronę.
CURSOR_JS = r"""
(() => {
  if (window.__fdCursor) return;
  window.__fdCursor = true;
  const install = () => {
    const style = document.createElement('style');
    style.textContent = `
      #fd-cursor { position: fixed; left: 0; top: 0; width: 28px; height: 28px; z-index: 2147483647; pointer-events: none;
        transform: translate(-100px, -100px); filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
      .fd-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 44px; height: 44px; margin: -22px 0 0 -22px;
        border-radius: 50%; background: rgba(8,127,117,.28); border: 2px solid rgba(8,127,117,.75); animation: fd-ripple .55s ease-out forwards; }
      @keyframes fd-ripple { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.35); opacity: 0; } }`;
    document.documentElement.appendChild(style);
    const cursor = document.createElement('div');
    cursor.id = 'fd-cursor';
    cursor.innerHTML = '<svg width="28" height="28" viewBox="0 0 28 28"><path d="M5 3 L5 22 L10 17.5 L13.6 25.2 L17 23.7 L13.5 16.2 L20.5 16.2 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(cursor);
    const place = (x, y) => { cursor.style.transform = `translate(${x - 5}px, ${y - 3}px)`; sessionStorage.setItem('fd-cursor', `${x},${y}`); };
    const saved = (sessionStorage.getItem('fd-cursor') || '').split(',').map(Number);
    if (saved.length === 2 && saved.every(Number.isFinite)) place(saved[0], saved[1]);
    window.addEventListener('mousemove', (e) => place(e.clientX, e.clientY), true);
    window.addEventListener('mousedown', (e) => {
      const r = document.createElement('div');
      r.className = 'fd-ripple'; r.style.left = `${e.clientX}px`; r.style.top = `${e.clientY}px`;
      document.documentElement.appendChild(r); setTimeout(() => r.remove(), 700);
    }, true);
  };
  if (document.documentElement) install(); else document.addEventListener('DOMContentLoaded', install);
})();
"""

# Płynne przewinięcie okna albo przewijanego kontenera (requestAnimationFrame, cubic in-out).
SCROLL_JS = r"""
async ({ target, y, dur }) => {
  const el = target ? document.querySelector(target) : null;
  const get = () => el ? el.scrollTop : window.scrollY;
  const set = (v) => el ? el.scrollTo({ top: v, behavior: 'instant' }) : window.scrollTo({ top: v, behavior: 'instant' });
  const start = get(), delta = y - start, t0 = performance.now();
  await new Promise((resolve) => {
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      set(start + delta * e);
      p < 1 ? requestAnimationFrame(step) : resolve();
    };
    requestAnimationFrame(step);
  });
  return get();
}
"""


@dataclass
class Zoom:
    t0: float
    t1: float
    rect: tuple[float, float, float, float] | None  # x, y, w, h w px CSS okna; None = cały ekran


@dataclass
class Caption:
    t0: float
    t1: float
    title: str
    text: str = ""


@dataclass
class Recorder:
    page: object
    frame_dir: Path
    frames: list[tuple[float, Path]] = field(default_factory=list)
    zooms: list[Zoom] = field(default_factory=list)
    captions: list[Caption] = field(default_factory=list)
    mx: float = VIEW_W * 0.55
    my: float = VIEW_H * 0.62
    _cdp: object = None
    _caption: Caption | None = None
    t_start: float = 0.0
    t_end: float = 0.0

    # --- nagrywanie ---------------------------------------------------------------
    async def start(self) -> None:
        self._cdp = await self.page.context.new_cdp_session(self.page)

        self.frame_dir.mkdir(parents=True, exist_ok=True)
        for old in self.frame_dir.glob("*.jpg"):
            old.unlink()

        async def on_frame(params: dict) -> None:
            # Klatki na dysk, nie do pamięci: kilka minut nagrania to kilka tysięcy dużych JPEG-ów.
            path = self.frame_dir / f"{len(self.frames):06d}.jpg"
            path.write_bytes(base64.b64decode(params["data"]))
            self.frames.append((params["metadata"]["timestamp"], path))
            try:
                await self._cdp.send("Page.screencastFrameAck", {"sessionId": params["sessionId"]})
            except Exception:
                pass

        self._cdp.on("Page.screencastFrame", lambda params: asyncio.ensure_future(on_frame(params)))
        await self._cdp.send("Page.startScreencast", {
            "format": "jpeg", "quality": 92, "maxWidth": int(VIEW_W * DSF), "maxHeight": int(VIEW_H * DSF), "everyNthFrame": 1,
        })
        await self.page.mouse.move(self.mx, self.my)
        self.t_start = time.time()

    async def stop(self) -> None:
        self.end_caption()
        self.t_end = time.time()
        await self._cdp.send("Page.stopScreencast")

    async def wait(self, seconds: float) -> None:
        await asyncio.sleep(seconds)

    # --- napisy i powiększenia ------------------------------------------------------
    def caption(self, title: str, text: str = "") -> None:
        """Pokaż napis na dole (do następnego napisu albo `end_caption`)."""
        self.end_caption()
        self._caption = Caption(time.time(), 0.0, title, text)

    def end_caption(self) -> None:
        if self._caption:
            self._caption.t1 = time.time()
            self.captions.append(self._caption)
            self._caption = None

    async def zoom_box(self, box: dict | tuple, pad: float = 40, dur: float = 1.0, max_scale: float = 1.8, wait: bool = True) -> None:
        """Powiększ kadr do prostokąta (px CSS okna) z marginesem; proporcje 16:9."""
        if isinstance(box, dict):
            box = (box["x"], box["y"], box["width"], box["height"])
        x, y, w, h = box
        x, y, w, h = x - pad, y - pad, w + 2 * pad, h + 2 * pad
        aspect = VIEW_W / VIEW_H
        if w / h < aspect:
            cx = x + w / 2
            w = h * aspect
            x = cx - w / 2
        else:
            cy = y + h / 2
            h = w / aspect
            y = cy - h / 2
        min_w = VIEW_W / max_scale
        if w < min_w:
            cx, cy = x + w / 2, y + h / 2
            w, h = min_w, min_w / aspect
            x, y = cx - w / 2, cy - h / 2
        w, h = min(w, VIEW_W), min(h, VIEW_H)
        x = min(max(0, x), VIEW_W - w)
        y = min(max(0, y), VIEW_H - h)
        now = time.time()
        self.zooms.append(Zoom(now, now + dur, (x, y, w, h)))
        if wait:
            await asyncio.sleep(dur)

    async def zoom_element(self, locator, **kwargs) -> None:
        await self.zoom_box(await locator.bounding_box(), **kwargs)

    async def zoom_out(self, dur: float = 0.9, wait: bool = True) -> None:
        now = time.time()
        self.zooms.append(Zoom(now, now + dur, None))
        if wait:
            await asyncio.sleep(dur)

    # --- mysz, przewijanie, klawiatura -------------------------------------------
    async def move(self, x: float, y: float, dur: float | None = None) -> None:
        """Ruch myszy po łuku z wygładzeniem; czas zależy od odległości."""
        sx, sy = self.mx, self.my
        dist = math.hypot(x - sx, y - sy)
        if dist < 1:
            return
        dur = dur if dur is not None else min(1.1, 0.35 + dist / 1400)
        steps = max(10, int(dur * 60))
        # Lekki łuk: przesunięcie prostopadłe do kierunku ruchu.
        nx, ny = -(y - sy) / dist, (x - sx) / dist
        bend = min(60.0, dist * 0.08)
        t0 = time.monotonic()
        for i in range(1, steps + 1):
            p = ease(i / steps)
            arc = math.sin(math.pi * p) * bend
            await self.page.mouse.move(sx + (x - sx) * p + nx * arc, sy + (y - sy) * p + ny * arc)
            delay = t0 + dur * i / steps - time.monotonic()
            if delay > 0:
                await asyncio.sleep(delay)
        self.mx, self.my = x, y

    async def move_to(self, locator, dx: float = 0.5, dy: float = 0.5, dur: float | None = None) -> dict:
        box = await locator.bounding_box()
        await self.move(box["x"] + box["width"] * dx, box["y"] + box["height"] * dy, dur)
        return box

    async def click(self, locator=None, pause: float = 0.25, **kwargs) -> None:
        if locator is not None:
            await self.move_to(locator, **kwargs)
        await asyncio.sleep(pause)
        await self.page.mouse.down()
        await asyncio.sleep(0.09)
        await self.page.mouse.up()

    async def type(self, text: str, delay: float = 0.13) -> None:
        for ch in text:
            await self.page.keyboard.type(ch)
            await asyncio.sleep(delay)

    async def scroll_to(self, y: float, dur: float = 1.2, target: str | None = None) -> float:
        return await self.page.evaluate(SCROLL_JS, {"target": target, "y": y, "dur": dur * 1000})

    async def scroll_by(self, dy: float, dur: float = 1.2) -> float:
        current = await self.page.evaluate("window.scrollY")
        return await self.scroll_to(current + dy, dur)

    async def scroll_into_view(self, locator, top: float = 120, dur: float = 1.2) -> float:
        """Przewiń tak, żeby element był `top` px pod górną krawędzią okna."""
        box = await locator.bounding_box()
        current = await self.page.evaluate("window.scrollY")
        return await self.scroll_to(max(0, current + box["y"] - top), dur)


# --- składanie filmu ---------------------------------------------------------------


def _rect_at(zooms: list[Zoom], t: float) -> tuple[float, float, float, float]:
    full = (0.0, 0.0, float(VIEW_W), float(VIEW_H))
    rect = full
    for z in zooms:
        if t < z.t0:
            break
        target = z.rect or full
        p = 1.0 if z.t1 <= z.t0 else ease((t - z.t0) / (z.t1 - z.t0))
        # Szerokość w skali logarytmicznej (równe tempo powiększania), środek liniowo.
        w = math.exp(math.log(rect[2]) + (math.log(target[2]) - math.log(rect[2])) * p)
        h = w * VIEW_H / VIEW_W
        cx = rect[0] + rect[2] / 2 + (target[0] + target[2] / 2 - rect[0] - rect[2] / 2) * p
        cy = rect[1] + rect[3] / 2 + (target[1] + target[3] / 2 - rect[1] - rect[3] / 2) * p
        x = min(max(0.0, cx - w / 2), VIEW_W - w)
        y = min(max(0.0, cy - h / 2), VIEW_H - h)
        rect = (x, y, w, h)
    return rect


def compose(rec: Recorder, out: Path, intro: Image.Image | None, outro: Image.Image | None, captions: dict[int, Image.Image],
            intro_s: float = 4.0, outro_s: float = 5.0, fade_s: float = 0.6) -> None:
    """Złóż film: plansza → nagranie (kadr, napisy) → plansza; wynik H.264 MP4."""
    out.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen([
        ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OUT_W}x{OUT_H}", "-r", str(FPS), "-i", "-",
        "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out),
    ], stdin=subprocess.PIPE)
    frames = sorted(rec.frames, key=lambda f: f[0])
    rec_len = rec.t_end - rec.t_start
    scale = (VIEW_W * DSF) / VIEW_W
    cache: dict[int, Image.Image] = {}

    def frame_at(t: float) -> Image.Image:
        # Ostatnia klatka przed czasem t (screencast wysyła klatki tylko po zmianie obrazu).
        lo, hi = 0, len(frames) - 1
        idx = 0
        while lo <= hi:
            mid = (lo + hi) // 2
            if frames[mid][0] <= t:
                idx, lo = mid, mid + 1
            else:
                hi = mid - 1
        if idx not in cache:
            cache.clear()
            cache[idx] = Image.open(frames[idx][1]).convert("RGB")
        return cache[idx]

    def recording(t_rel: float) -> Image.Image:
        t = rec.t_start + t_rel
        src = frame_at(t)
        x, y, w, h = _rect_at(rec.zooms, t)
        k = src.width / VIEW_W
        img = src.resize((OUT_W, OUT_H), Image.Resampling.BICUBIC, box=(x * k, y * k, (x + w) * k, (y + h) * k))
        for i, cap in enumerate(rec.captions):
            if cap.t0 <= t <= cap.t1 and i in captions:
                alpha = min(1.0, (t - cap.t0) / 0.35, (cap.t1 - t) / 0.35)
                layer = captions[i]
                if alpha < 1:
                    layer = layer.copy()
                    layer.putalpha(layer.getchannel("A").point(lambda a: int(a * alpha)))
                img.paste(layer, (0, 0), layer)
        return img

    def write(img: Image.Image) -> None:
        proc.stdin.write(img.tobytes())

    blank = Image.new("RGB", (OUT_W, OUT_H), "white")

    def dip(a: Image.Image, b: Image.Image, p: float) -> Image.Image:
        """Przejście przez biel: bez podwójnego obrazu dwóch ekranów z tekstem."""
        return Image.blend(a, blank, min(1.0, p * 2)) if p < 0.5 else Image.blend(blank, b, min(1.0, p * 2 - 1))

    def card(img: Image.Image, seconds: float, fade_into: Image.Image | None, fade_from: Image.Image | None) -> None:
        n = int(seconds * FPS)
        nf = int(fade_s * FPS)
        for i in range(n):
            frame = img
            if fade_from is not None and i < nf:
                frame = dip(fade_from, img, 0.5 + (i + 1) / nf / 2)
            if fade_into is not None and i >= n - nf:
                frame = dip(img, fade_into, (i - (n - nf) + 1) / nf / 2)
            write(frame)

    first, last = recording(0.0), recording(rec_len)
    if intro is not None:
        card(intro.convert("RGB"), intro_s, first, None)
    total, half = int(rec_len * FPS), max(1, int(fade_s * FPS / 2))
    for i in range(total):
        frame = recording(i / FPS)
        # Druga połowa przejścia przez biel: wejście nagrania po planszy i wyjście przed planszą końcową.
        if intro is not None and i < half:
            frame = Image.blend(blank, frame, (i + 1) / half)
        if outro is not None and i >= total - half:
            frame = Image.blend(frame, blank, (i - (total - half) + 1) / half)
        write(frame)
    if outro is not None:
        card(outro.convert("RGB"), outro_s, None, last)
    proc.stdin.close()
    proc.wait()
    if proc.returncode:
        raise SystemExit(f"ffmpeg zakończył się kodem {proc.returncode}")
