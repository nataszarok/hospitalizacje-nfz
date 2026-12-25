import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CHART_COLORS, CHART_COLORS_LIGHT, LIGHT_TOKENS } from "@/lib/chartPalette";

// Pilnuje tokenów kolorów z globals.css (DESIGN.md, sekcja 2): jeden zestaw --color-* na :root,
// szarości tylko z rodziny z odcieniem zieleni.
const SRC = join(__dirname, "..", "..");

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : cssFiles(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
}

const globals = readFileSync(join(SRC, "app", "globals.css"), "utf8");
const rootTokens = new Set([...globals.matchAll(/(--color-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
const files = cssFiles(SRC).map((path) => ({ name: relative(SRC, path), css: readFileSync(path, "utf8") }));

// Kolory danych (DESIGN.md, 2.2) — błękity, nie szarości.
// Tło skali map i najjaśniejszy błękit trybu nocnego też są kolorami danych.
const DATA_COLORS = new Set(["#E4EAF4", "#B5C7E6", "#9DB4DB", "#E1E9F5", "#1F2C42", "#0A1430", "#DCE6F5"]);

// Chłodne szarości dawnego dashboardu (rodzina „#667085”): niebieskawe, mało nasycone.
function isCoolGray(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return !DATA_COLORS.has(hex) && Math.max(r, g, b) - Math.min(r, g, b) <= 45 && b > g && g >= r;
}

describe("tokeny kolorów", () => {
  it("globals.css definiuje rdzeń, dane, sygnał i plakietkę „szacunek”", () => {
    for (const token of [
      "--color-primary", "--color-text", "--color-text-secondary", "--color-text-tertiary", "--color-border", "--color-border-strong",
      "--color-data", "--color-data-strong", "--color-data-soft", "--color-data-muted", "--color-data-mid", "--color-data-faint", "--color-data-neutral-strong", "--color-data-neutral", "--color-data-neutral-faint",
      "--color-signal", "--color-estimate-bg", "--color-estimate-fg", "--color-positive",
    ]) {
      expect(rootTokens).toContain(token);
    }
  });

  it("CSS używa tylko tokenów --color-* zdefiniowanych na :root", () => {
    const unknown = files.flatMap(({ name, css }) => [...css.matchAll(/var\((--color-[a-z0-9-]+)/g)]
      .map((m) => m[1]).filter((token) => !rootTokens.has(token)).map((token) => `${name}: ${token}`));
    expect(unknown).toEqual([]);
  });

  it("dawne tokeny (--primary, --text, --muted…) nie wracają", () => {
    const legacy = files.flatMap(({ name, css }) => [...css.matchAll(/var\(--(primary|data|text|muted|border|soft|sidebar|panel)\)/g)]
      .map((m) => `${name}: --${m[1]}`));
    expect(legacy).toEqual([]);
  });

  it("CSS nie zawiera chłodnych szarości dawnego dashboardu", () => {
    const grays = files.flatMap(({ name, css }) => [...css.matchAll(/#[0-9a-fA-F]{6}\b/g)]
      .map((m) => m[0].toUpperCase()).filter(isCoolGray).map((hex) => `${name}: ${hex}`));
    expect(grays).toEqual([]);
  });

  it("stałe wykresów w chartPalette.ts mają wartości tokenów z globals.css (motyw jasny)", () => {
    const lightBlock = globals.slice(0, globals.indexOf(':root[data-mantine-color-scheme="dark"]'));
    const tokenValue = (token: string) => lightBlock.match(new RegExp(`${token}\\s*:\\s*([^;]+);`))?.[1]?.trim().toUpperCase();
    for (const [token, value] of Object.entries(LIGHT_TOKENS)) expect(value.toUpperCase(), token).toBe(tokenValue(token));
    // Komponenty dostają zmienne CSS (kolor zmienia się z motywem), podgląd linku — jasne wartości.
    for (const [key, value] of Object.entries(CHART_COLORS)) {
      expect(value).toMatch(/^var\(--color-[a-z0-9-]+\)$/);
      expect(CHART_COLORS_LIGHT[key as keyof typeof CHART_COLORS]).toBe(LIGHT_TOKENS[value.slice(4, -1) as keyof typeof LIGHT_TOKENS]);
    }
  });

  it("tryb nocny (DESIGN.md 2.5) nadpisuje każdy token koloru z :root i nie dodaje nowych", () => {
    const start = globals.indexOf(':root[data-mantine-color-scheme="dark"]');
    expect(start).toBeGreaterThan(0);
    const darkBlock = globals.slice(start, globals.indexOf("}", start));
    const darkTokens = new Set([...darkBlock.matchAll(/(--color-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    expect([...rootTokens].filter((token) => !darkTokens.has(token))).toEqual([]);
    expect([...darkTokens].filter((token) => !rootTokens.has(token))).toEqual([]);
    expect(darkBlock).toContain("color-scheme:dark");
  });
});

function declarations(css: string, property: string): string[] {
  return [...css.matchAll(new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;}]+)`, "g"))].map((m) => m[1].replace(/!important/, "").trim());
}

describe("tokeny kształtu", () => {
  it("border-radius używa tylko tokenów --radius-* (plakietka, kontrolka, karta, chip), 0 albo 50%", () => {
    const wrong = files.flatMap(({ name, css }) => declarations(css, "border-radius")
      .filter((value) => !value.split(/\s+/).every((part) => /^(0|50%|var\(--radius-(badge|control|card|pill)\)|var\(--[a-z-]+-radius\))$/.test(part)))
      .map((value) => `${name}: ${value}`));
    expect(wrong).toEqual([]);
  });

  it("box-shadow używa tokenów cienia; poza nimi tylko obrysy (pierścień, linia wewnętrzna)", () => {
    const wrong = files.flatMap(({ name, css }) => declarations(css, "box-shadow")
      .filter((value) => !/^(none|var\(--shadow-(soft|float)\)|inset .*|0 0 0 [\d.]+px .*|0 1px 0 .*)$/.test(value))
      .map((value) => `${name}: ${value}`));
    expect(wrong).toEqual([]);
  });
});

describe("tabele bez przewijania w poziomie (DESIGN.md 7.1)", () => {
  it("globals.css ukrywa kolumny priorytetu 3 poniżej 900 px i priorytetu 2 poniżej 640 px kontenera", () => {
    expect(globals).toMatch(/\.priority-table\s*\{[^}]*container-type:\s*inline-size/);
    expect(globals).toMatch(/@container \(max-width: 899px\)\s*\{\s*\.priority-table \.col-p3\s*\{\s*display:\s*none/);
    expect(globals).toMatch(/@container \(max-width: 639px\)\s*\{\s*\.priority-table \.col-p2\s*\{\s*display:\s*none/);
  });

  it("żadna tabela nie wymusza szerokości większej niż kontener", () => {
    // Dawne `min-width: 1280px` (porównanie JGP) i `min-width: 620px` (oddziały) dawały przewijanie w poziomie.
    // Minimalna szerokość komórki nazwy (np. 260–320 px) jest dozwolona; tabela szersza niż telefon i tablet — nie.
    const forced = files.flatMap(({ name, css }) => [...css.matchAll(/table[^{]*\{[^}]*min-width:\s*(\d{3,})px/g)]
      .filter((m) => Number(m[1]) >= 600)
      .map((m) => `${name}: ${m[1]}px`));
    expect(forced).toEqual([]);
  });

  it("jedna szerokość strony: bez dawnego obszaru roboczego 1680 px", () => {
    expect(files.filter(({ css }) => css.includes("--atlas-workspace-max")).map(({ name }) => name)).toEqual([]);
    expect(globals).toMatch(/--atlas-sidebar-width:\s*300px/);
  });
});

describe("wykresy Plotly", () => {
  it("dymek może wychodzić poza wykres: warstwy SVG Plotly nie przycinają treści (DESIGN.md 6.3)", () => {
    expect(globals).toMatch(/\.js-plotly-plot \.plotly \.main-svg\.main-svg\s*\{\s*overflow:\s*visible;/);
  });
});

// Link (DESIGN.md 7.0): jedna reguła bazowa w globals.css, komponenty nie wpisują koloru linku w tekście sami.
describe("link", () => {
  it("globals.css: link w zieleni operacyjnej, hover ciemniejszy, ten sam kolor po odwiedzeniu", () => {
    expect(globals).toMatch(/:where\(a\)\s*\{[^}]*color:\s*var\(--color-primary-hover\)/);
    expect(globals).toMatch(/:where\(a:hover, a:active\)\s*\{[^}]*color:\s*var\(--color-primary-active\)/);
    expect(globals).not.toMatch(/a:visited/);
  });

  it("żaden moduł nie barwi linku błękitem danych ani kolorem wpisanym na stałe", () => {
    const linkColor = /(?:^|[\s,}])a(?::[a-z-]+)?\s*\{[^}]*?(?<![a-z-])color:\s*([^;}]+)/gm;
    const offenders = files.filter(({ name }) => name !== join("app", "globals.css"))
      .flatMap(({ name, css }) => [...css.matchAll(linkColor)]
        .filter((match) => match[1].includes("--color-data") || /#[0-9a-f]{3,8}\b|\b(blue|purple)\b/i.test(match[1]))
        .map((match) => `${name}: ${match[0].trim().slice(0, 60)}`));
    expect(offenders).toEqual([]);
  });
});
