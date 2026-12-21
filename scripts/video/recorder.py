"""Nagrywanie filmów-przewodników po portalu: przeglądarka z kursorem, płynne przewijanie, powiększenia i napisy.

Jak to działa:
1. Playwright (Chromium bez okna) otwiera zbudowaną stronę (`dist/`, serwer lokalny).
2. CDP `Page.startScreencast` zapisuje klatki JPEG z czasem (klatka tylko po zmianie obrazu).
3. Skrypt scenariusza rusza myszą, przewija i klika; zapisuje na osi czasu powiększenia i kwestie lektora.
   Lektor (`Narrator`, model Wilga) mówi zdania nagrane przed nagraniem obrazu; scena trwa co najmniej tyle co kwestia.
4. `compose()` składa film: plansze tytułowe, obraz strony w ramce z pasem napisów pod spodem, kadrowanie
   (powiększenie z wygładzeniem), głos → ffmpeg (H.264 + AAC + ścieżka napisów); obok zapisuje plik `.srt`.

Kursor rysuje nakładka w stronie (`CURSOR_JS`), bo screencast nie pokazuje systemowego kursora.
Powiększenie liczymy przy składaniu, nie w stronie: układ strony się nie zmienia, a obraz ma zapas rozdzielczości (DSF).
"""

from __future__ import annotations

import asyncio
import base64
import math
import subprocess
import time
import wave
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

FPS = 30


@dataclass(frozen=True)
class Layout:
    """Układ filmu. Okno przeglądarki (px CSS) × gęstość = klatka; obraz strony w ramce (`stage`), pod nim pas napisów."""
    name: str
    view_w: int
    view_h: int
    dsf: float
    out_w: int
    out_h: int
    stage: tuple[int, int, int, int]  # x, y, szerokość, wysokość obrazu strony w filmie
    caption_bottom: int  # odstęp dolnej krawędzi napisu od dołu klatki (napis rośnie w górę: 1–3 wiersze)
    caption_font: int
    caption_max_w: int
    touch: bool  # kursor jako dotyk palca (telefon) zamiast strzałki


# Poziomy (YouTube, prezentacja): okno 1600×900, klatki 2400×1350.
# Napisy duże (film idzie też na X, gdzie odtwarzacz jest mały): obraz strony mniejszy, żeby dwa wiersze napisu zmieściły się pod nim.
DESKTOP = Layout("desktop", 1600, 900, 1.5, 1920, 1080, (168, 16, 1584, 891), 16, 44, 1720, False)
# Pionowy (telefon: Reels, Shorts, TikTok): mobilny układ strony 400×640, klatki 1200×1920.
PHONE = Layout("phone", 400, 640, 3.0, 1080, 1920, (40, 48, 1000, 1600), 22, 54, 1010, True)
L = DESKTOP


def use(layout: Layout) -> None:
    """Wybierz układ przed nagraniem (moduł trzyma jeden bieżący układ)."""
    global L
    L = layout


STAGE_BG = "#EDF4F1"  # --color-background-muted
AUDIO_RATE = 24000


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


# Nakładka kursora: strzałka (komputer) albo kółko palca (telefon, `__TOUCH__` = true) i fala przy kliknięciu. Pozycja w sessionStorage, żeby kursor nie skakał po przejściu na inną stronę.
CURSOR_JS = r"""
(() => {
  if (window.__fdCursor) return;
  window.__fdCursor = true;
  const touch = __TOUCH__;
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
    if (touch) {
      // Palec widać tylko przy dotyku i wskazaniu (Recorder.move / lift ustawia przezroczystość).
      cursor.style.cssText = 'width:30px;height:30px;border-radius:50%;background:rgba(28,53,52,.30);border:2px solid rgba(255,255,255,.9);filter:drop-shadow(0 1px 3px rgba(0,0,0,.35));opacity:0;transition:opacity .16s';
    } else cursor.innerHTML = '<svg width="28" height="28" viewBox="0 0 28 28"><path d="M5 3 L5 22 L10 17.5 L13.6 25.2 L17 23.7 L13.5 16.2 L20.5 16.2 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(cursor);
    const place = (x, y) => { cursor.style.transform = touch ? `translate(${x - 17}px, ${y - 17}px)` : `translate(${x - 5}px, ${y - 3}px)`; sessionStorage.setItem('fd-cursor', `${x},${y}`); };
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

def cursor_js() -> str:
    """Skrypt nakładki kursora dla bieżącego układu."""
    return CURSOR_JS.replace("__TOUCH__", "true" if L.touch else "false")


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
    """Napis pod obrazem: jedno zdanie lektora (czas ścienny nagrania albo sekundy planszy)."""
    t0: float
    t1: float
    text: str


@dataclass
class Line:
    """Kwestia lektora: dźwięk i zdania z czasem względem początku kwestii."""
    audio: np.ndarray
    sentences: list[tuple[float, float, str]]

    @property
    def duration(self) -> float:
        return len(self.audio) / AUDIO_RATE


class Narrator:
    """Lektor: model Wilga (lion-ai/wilga, CC BY-NC 4.0), polski, na CPU. `pip install wilga`."""

    def __init__(self, voice: str = "marta", speed: float = 1.0, gap: float = 0.32) -> None:
        import wilga  # type: ignore

        self.tts = wilga.load("pl")
        self.voice, self.speed, self.gap = voice, speed, gap

    def line(self, *sentences: str | tuple[str, str]) -> Line:
        """Zdania jako tekst albo para (napis, wymowa), np. ("funduszdanych.pl", "fundusz danych kropka pe el")."""
        parts, chunks, t = [], [], 0.0
        silence = np.zeros(int(self.gap * AUDIO_RATE), dtype=np.float32)
        for i, sentence in enumerate(sentences):
            shown, spoken = (sentence, sentence) if isinstance(sentence, str) else sentence
            audio = np.asarray(self.tts.speak(spoken, voice=self.voice, speed=self.speed), dtype=np.float32).reshape(-1)
            audio = _trim_silence(audio)
            parts.append((t, t + len(audio) / AUDIO_RATE, shown))
            chunks.append(audio)
            t += len(audio) / AUDIO_RATE
            if i < len(sentences) - 1:
                chunks.append(silence)
                t += self.gap
        return Line(np.concatenate(chunks), parts)


def _trim_silence(audio: np.ndarray, threshold: float = 0.01) -> np.ndarray:
    loud = np.flatnonzero(np.abs(audio) > threshold)
    if not len(loud):
        return audio
    pad = int(0.04 * AUDIO_RATE)
    return audio[max(0, loud[0] - pad): loud[-1] + pad]


def line_captions(line: Line, start: float) -> list[Caption]:
    """Napisy kwestii: zdanie widać od swojego początku do początku następnego (ostatnie: do końca + 0,5 s)."""
    out = []
    for i, (a, b, text) in enumerate(line.sentences):
        end = line.sentences[i + 1][0] if i + 1 < len(line.sentences) else b + 0.5
        out.append(Caption(start + a, start + end, text))
    return out


@dataclass
class Recorder:
    page: object
    frame_dir: Path
    frames: list[tuple[float, Path]] = field(default_factory=list)
    zooms: list[Zoom] = field(default_factory=list)
    captions: list[Caption] = field(default_factory=list)
    speech: list[tuple[float, Line]] = field(default_factory=list)
    mx: float = -1.0
    my: float = -1.0
    _cdp: object = None
    _speech_end: float = 0.0
    _down: bool = False  # telefon: palec na ekranie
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
            "format": "jpeg", "quality": 92, "maxWidth": int(L.view_w * L.dsf), "maxHeight": int(L.view_h * L.dsf), "everyNthFrame": 1,
        })
        if self.mx < 0:
            self.mx, self.my = L.view_w * 0.55, L.view_h * 0.62
        await self.page.mouse.move(self.mx, self.my)
        self.t_start = time.time()

    async def stop(self) -> None:
        await self.hold(0.6)
        self.t_end = time.time()
        await self._cdp.send("Page.stopScreencast")

    async def wait(self, seconds: float) -> None:
        await asyncio.sleep(seconds)

    # --- lektor i powiększenia ------------------------------------------------------
    def say(self, line: Line) -> float:
        """Lektor zaczyna kwestię teraz (po poprzedniej). Zwraca czas kwestii; `hold()` czeka na jej koniec."""
        now = max(time.time(), self._speech_end + 0.15)
        self.speech.append((now, line))
        self.captions.extend(line_captions(line, now))
        self._speech_end = now + line.duration
        return line.duration

    async def at(self, sentence: int) -> None:
        """Poczekaj na początek zdania `sentence` bieżącej kwestii (ruch obrazu w rytm lektora)."""
        start, line = self.speech[-1]
        delay = start + line.sentences[sentence][0] - time.time()
        if delay > 0:
            await asyncio.sleep(delay)

    def sentence_len(self, sentence: int) -> float:
        _, line = self.speech[-1]
        a, b, _ = line.sentences[sentence]
        return b - a

    async def hold(self, pad: float = 0.3) -> None:
        """Poczekaj, aż lektor skończy bieżącą kwestię."""
        delay = self._speech_end + pad - time.time()
        if delay > 0:
            await asyncio.sleep(delay)

    async def zoom_box(self, box: dict | tuple, pad: float = 40, dur: float = 1.0, max_scale: float = 1.8, wait: bool = True) -> None:
        """Powiększ kadr do prostokąta (px CSS okna) z marginesem; proporcje 16:9."""
        if isinstance(box, dict):
            box = (box["x"], box["y"], box["width"], box["height"])
        x, y, w, h = box
        x, y, w, h = x - pad, y - pad, w + 2 * pad, h + 2 * pad
        aspect = L.view_w / L.view_h
        if w / h < aspect:
            cx = x + w / 2
            w = h * aspect
            x = cx - w / 2
        else:
            cy = y + h / 2
            h = w / aspect
            y = cy - h / 2
        min_w = L.view_w / max_scale
        if w < min_w:
            cx, cy = x + w / 2, y + h / 2
            w, h = min_w, min_w / aspect
            x, y = cx - w / 2, cy - h / 2
        w, h = min(w, L.view_w), min(h, L.view_h)
        x = min(max(0, x), L.view_w - w)
        y = min(max(0, y), L.view_h - h)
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
    async def _finger(self, visible: bool) -> None:
        await self.page.evaluate("(v) => { const c = document.getElementById('fd-cursor'); if (c) c.style.opacity = v ? '1' : '0'; }", visible)

    async def lift(self) -> None:
        """Telefon: palec znika z ekranu, a mysz czeka w nagłówku strony (nie dotyka wykresów przy przewijaniu)."""
        if not L.touch or not self._down:
            return
        await self._finger(False)
        await asyncio.sleep(0.18)
        self.mx, self.my = L.view_w * 0.55, 22.0
        await self.page.mouse.move(self.mx, self.my)
        self._down = False

    async def move(self, x: float, y: float, dur: float | None = None) -> None:
        """Ruch myszy po łuku z wygładzeniem; czas zależy od odległości.

        Telefon: daleki ruch to nowe dotknięcie (palec pojawia się w celu), bliski — przesunięcie palca.
        """
        sx, sy = self.mx, self.my
        dist = math.hypot(x - sx, y - sy)
        if L.touch and (not self._down or dist > 160):
            await self._finger(False)
            await self.page.mouse.move(x, y)
            self.mx, self.my = x, y
            await self._finger(True)
            self._down = True
            await asyncio.sleep(min(0.5, dur or 0.35))
            return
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
        if L.touch:
            await asyncio.sleep(0.3)
            await self.lift()

    async def type(self, text: str, delay: float = 0.13) -> None:
        for ch in text:
            await self.page.keyboard.type(ch)
            await asyncio.sleep(delay)

    async def scroll_to(self, y: float, dur: float = 1.2, target: str | None = None) -> float:
        await self.lift()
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
    full = (0.0, 0.0, float(L.view_w), float(L.view_h))
    rect = full
    for z in zooms:
        if t < z.t0:
            break
        target = z.rect or full
        p = 1.0 if z.t1 <= z.t0 else ease((t - z.t0) / (z.t1 - z.t0))
        # Szerokość w skali logarytmicznej (równe tempo powiększania), środek liniowo.
        w = math.exp(math.log(rect[2]) + (math.log(target[2]) - math.log(rect[2])) * p)
        h = w * L.view_h / L.view_w
        cx = rect[0] + rect[2] / 2 + (target[0] + target[2] / 2 - rect[0] - rect[2] / 2) * p
        cy = rect[1] + rect[3] / 2 + (target[1] + target[3] / 2 - rect[1] - rect[3] / 2) * p
        x = min(max(0.0, cx - w / 2), L.view_w - w)
        y = min(max(0.0, cy - h / 2), L.view_h - h)
        rect = (x, y, w, h)
    return rect


def _srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def compose(rec: Recorder, out: Path, intro: Image.Image, outro: Image.Image, caption_imgs: dict[str, Image.Image],
            intro_line: Line | None = None, outro_line: Line | None = None, fade_s: float = 0.6) -> None:
    """Złóż film: plansza → nagranie w ramce → plansza, napisy pod obrazem, głos lektora; obok plik `.srt`.

    `caption_imgs`: napis → przezroczysty obraz na całą klatkę (rysuje go przeglądarka krojem strony).
    """
    out.parent.mkdir(parents=True, exist_ok=True)
    lead = 0.5  # lektor zaczyna planszę chwilę po jej pojawieniu się
    intro_s = max(2.8, lead + (intro_line.duration if intro_line else 0) + 0.8)
    outro_s = max(5.0, lead + (outro_line.duration if outro_line else 0) + 1.6)
    rec_len = rec.t_end - rec.t_start
    total_s = intro_s + rec_len + outro_s

    # Napisy na wspólnej osi filmu (sekundy od początku).
    captions: list[Caption] = []
    if intro_line:
        captions += line_captions(intro_line, lead)
    captions += [Caption(c.t0 - rec.t_start + intro_s, c.t1 - rec.t_start + intro_s, c.text) for c in rec.captions]
    if outro_line:
        captions += line_captions(outro_line, intro_s + rec_len + lead)
    captions.sort(key=lambda c: c.t0)
    for a, b in zip(captions, captions[1:]):
        a.t1 = min(a.t1, b.t0)
    srt = out.with_suffix(".srt")
    srt.write_text("\n".join(f"{i}\n{_srt_time(c.t0)} --> {_srt_time(c.t1)}\n{c.text}\n" for i, c in enumerate(captions, 1)), encoding="utf-8")

    # Głos: kwestie w miejscach z osi czasu, mono 24 kHz.
    audio = np.zeros(int(total_s * AUDIO_RATE) + AUDIO_RATE, dtype=np.float32)

    def place(line: Line, at: float) -> None:
        i = int(at * AUDIO_RATE)
        audio[i:i + len(line.audio)] += line.audio[: max(0, len(audio) - i)]

    if intro_line:
        place(intro_line, lead)
    for t, line in rec.speech:
        place(line, t - rec.t_start + intro_s)
    if outro_line:
        place(outro_line, intro_s + rec_len + lead)
    peak = float(np.max(np.abs(audio))) or 1.0
    wav = out.with_name(out.stem + "-glos.wav")
    with wave.open(str(wav), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(AUDIO_RATE)
        f.writeframes((np.clip(audio / peak * 0.89, -1, 1) * 32767).astype("<i2").tobytes())

    proc = subprocess.Popen([
        ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{L.out_w}x{L.out_h}", "-r", str(FPS), "-i", "-",
        "-i", str(wav), "-i", str(srt), "-map", "0:v", "-map", "1:a", "-map", "2:s",
        "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
        # Głośność jak w serwisach wideo: −16 LUFS.
        "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "160k", "-c:s", "mov_text", "-metadata:s:s:0", "language=pol", "-metadata:s:a:0", "language=pol",
        "-shortest", "-movflags", "+faststart", str(out),
    ], stdin=subprocess.PIPE)

    frames = sorted(rec.frames, key=lambda f: f[0])
    cache: dict[int, Image.Image] = {}

    # Tło sceny: jasne pole, cień i zaokrąglone rogi obrazu strony.
    stage = Image.new("RGB", (L.out_w, L.out_h), STAGE_BG)
    shadow = Image.new("L", (L.out_w, L.out_h), 0)
    ImageDraw.Draw(shadow).rounded_rectangle((L.stage[0], L.stage[1] + 6, L.stage[0] + L.stage[2], L.stage[1] + L.stage[3] + 6), 16, fill=70)
    stage.paste(Image.new("RGB", (L.out_w, L.out_h), "#1C3534"), (0, 0), shadow.filter(ImageFilter.GaussianBlur(14)))
    mask = Image.new("L", (L.stage[2], L.stage[3]), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, L.stage[2] - 1, L.stage[3] - 1), 14, fill=255)
    blank = Image.new("RGB", (L.out_w, L.out_h), "white")

    def frame_at(t: float) -> Image.Image:
        # Ostatnia klatka przed czasem t (screencast wysyła klatki tylko po zmianie obrazu).
        lo, hi, idx = 0, len(frames) - 1, 0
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

    def with_captions(img: Image.Image, t: float) -> Image.Image:
        for c in captions:
            if c.t0 <= t < c.t1:
                alpha = min(1.0, (t - c.t0) / 0.15, (c.t1 - t) / 0.15)
                layer = caption_imgs[c.text]
                if alpha < 1:
                    layer = layer.copy()
                    layer.putalpha(layer.getchannel("A").point(lambda a: int(a * alpha)))
                img.paste(layer, (0, 0), layer)
        return img

    def recording(t_rel: float) -> Image.Image:
        t = rec.t_start + t_rel
        src = frame_at(t)
        x, y, w, h = _rect_at(rec.zooms, t)
        k = src.width / L.view_w
        page = src.resize((L.stage[2], L.stage[3]), Image.Resampling.BICUBIC, box=(x * k, y * k, (x + w) * k, (y + h) * k))
        img = stage.copy()
        img.paste(page, (L.stage[0], L.stage[1]), mask)
        return img

    def dip(a: Image.Image, b: Image.Image, p: float) -> Image.Image:
        """Przejście przez biel: bez podwójnego obrazu dwóch ekranów z tekstem."""
        return Image.blend(a, blank, min(1.0, p * 2)) if p < 0.5 else Image.blend(blank, b, min(1.0, p * 2 - 1))

    nf = int(fade_s * FPS)
    n_intro, n_rec, n_outro = int(intro_s * FPS), int(rec_len * FPS), int(outro_s * FPS)
    intro_rgb, outro_rgb = intro.convert("RGB"), outro.convert("RGB")
    for i in range(n_intro):
        img = intro_rgb if i < n_intro - nf else dip(intro_rgb, blank, (i - (n_intro - nf) + 1) / nf / 2)
        proc.stdin.write(with_captions(img.copy(), i / FPS).tobytes())
    half = max(1, nf // 2)
    for i in range(n_rec):
        img = recording(i / FPS)
        if i < half:
            img = Image.blend(blank, img, (i + 1) / half)
        if i >= n_rec - half:
            img = Image.blend(img, blank, (i - (n_rec - half) + 1) / half)
        proc.stdin.write(with_captions(img, intro_s + i / FPS).tobytes())
    for i in range(n_outro):
        img = outro_rgb if i >= nf else dip(blank, outro_rgb, 0.5 + (i + 1) / nf / 2)
        proc.stdin.write(with_captions(img.copy(), intro_s + rec_len + i / FPS).tobytes())
    proc.stdin.close()
    proc.wait()
    wav.unlink(missing_ok=True)
    if proc.returncode:
        raise SystemExit(f"ffmpeg zakończył się kodem {proc.returncode}")
