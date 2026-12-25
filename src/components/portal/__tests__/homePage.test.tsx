/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { HomePage } from "@/components/portal/HomePage";
import type { HomeStats } from "@/lib/homeStats";
import type { HospitalHomeStats, HospitalMapStats } from "@/lib/hospitalHomeStats";
import type { WardHomeStats } from "@/lib/wardHomeStats";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const highlights = { yearFrom: "2024", yearTo: "2025", hospitalizations: 7_832_118, providers: 833, jgpGroups: 693 };

const group = (code: string, name: string, latest: number, previous: number) =>
  ({ code, name, latest, previous, changePct: ((latest - previous) / previous) * 100 });

const stats: HomeStats = {
  latestYear: "2025",
  previousYear: "2024",
  years: [
    { year: "2024", hospitalizations: 5_874_286, urgentPct: 38.6, plannedPct: 56.6, otherPct: 4.8, months: 12 },
    { year: "2025", hospitalizations: 5_972_504, urgentPct: 37.7, plannedPct: 57.6, otherPct: 4.7, months: 12 },
  ],
  topGroups: [group("B19G", "USUNIĘCIE ZAĆMY - KATEGORIA II", 341_910, 320_214), group("N01", "PORÓD", 126_576, 135_760)],
  changes: { up: [group("A66", "PADACZKA - DIAGNOSTYKA I LECZENIE", 11_374, 4_142)], down: [group("G36", "OSTRE ZAPALENIE TRZUSTKI", 2_712, 4_767)] },
  regions: {
    map: { version: 1, source: "test", viewBox: [100, 100], regions: [["07", "Mazowieckie", "M0 0h10v10z", [5, 5]], ["12", "Śląskie", "M20 20h10v10z", [25, 25]]] },
    cells: [
      { owNfz: "07", name: "Mazowieckie", population: 5_500_000, hospitalizations: 1_100, per100k: 20, deaths: 0, mortalityPct: 0, urgentPct: 0, column: 3, row: 1, shortName: "MAZ", ratio: 1.1, position: 0 },
      { owNfz: "12", name: "Śląskie", population: 4_300_000, hospitalizations: 731, per100k: 17, deaths: 0, mortalityPct: 0, urgentPct: 0, column: 2, row: 3, shortName: "ŚLĄ", ratio: 0.9, position: 0 },
    ],
    national: 18.7,
  },
};

const hospitals: HospitalHomeStats = {
  profiles: 833,
  withBeds: 712,
  medianBeds: 116.5,
  withSor: 243,
  sorUnits: 249,
  beds: [{ label: "bez łóżek", count: 121 }, { label: "1–99", count: 310 }],
  comparison: {
    pairsA: 5056,
    hospitalsWithPeers: 452,
    example: { key: "04|9251723350", name: "SZPITAL W NOWEJ SOLI", city: "NOWA SÓL", peerCount: 40, peers: [{ key: "07|1111111111", name: "SZPITAL W OSTROŁĘCE", city: "OSTROŁĘKA", distance: 5.5 }] },
  },
};

const renderHome = (overrides: Partial<HomeStats> = {}, hospitalOverrides: Partial<HospitalHomeStats> = {}) =>
  render(<HomePage highlights={highlights} stats={{ ...stats, ...overrides }} hospitals={{ ...hospitals, ...hospitalOverrides }} />);

afterEach(cleanup);

describe("Strona główna", () => {
  it("pokazuje w hero wyszukiwarkę i jeden link do ścieżek", () => {
    renderHome();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Publiczna ochronazdrowia w liczbach.");
    const hero = screen.getByRole("heading", { level: 1 }).closest("section")!;
    expect(within(hero).getByRole("search")).toBeInTheDocument();
    expect(within(hero).getByRole("combobox", { name: "Szukaj grupy JGP albo szpitala" })).toBeInTheDocument();
    expect(within(hero).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["#odkrywaj"]);
    expect(screen.getByRole("img", { name: /sala operacyjna/ })).toBeInTheDocument();
    expect(document.getElementById("odkrywaj")).toContainElement(screen.getByRole("heading", { name: "Cztery ścieżki przez dane." }));
  });

  it("pokazuje w pasku faktów liczby z danych, a nie same etykiety", () => {
    renderHome();
    const facts = screen.getByRole("region", { name: "Informacje o danych" });
    expect(facts).toHaveTextContent("2024–2025Zakres danych NFZ");
    expect(facts).toHaveTextContent("ponad 7 mlnHospitalizacji JGP (szacunek)");
    expect(facts).toHaveTextContent("833Świadczeniodawców");
    expect(facts).toHaveTextContent("693Grup JGP");
  });

  it("prowadzi czterema ścieżkami do katalogu JGP, szpitali, eksploratora i finansów, z odnośnikami na skróty", () => {
    renderHome();
    const paths = screen.getByRole("region", { name: "Cztery ścieżki przez dane." });
    const items = within(paths).getAllByRole("listitem").filter((item) => item.querySelector("h3"));
    expect(items.map((item) => item.querySelector("h3")?.textContent)).toEqual([
      "Co, gdzie i za ile leczą szpitale",
      "Jak wygląda konkretny szpital",
      "Własny zakres: grupy, obszar, okres",
      "Ile szpitale tracą i ile są winne",
    ]);
    expect(within(paths).getByRole("link", { name: /Finanse szpitali/ })).toHaveAttribute("href", "/finanse");
    expect(within(paths).getByRole("link", { name: "Koszty a przychody" })).toHaveAttribute("href", "/finanse#finanse-tempo-karta");
    expect(within(paths).getByRole("link", { name: "Mapa płynności" })).toHaveAttribute("href", "/finanse#finanse-mapa-wykres");
    expect(within(paths).getByRole("link", { name: /Katalog grup JGP/ })).toHaveAttribute("href", "/jgp");
    expect(within(paths).getByRole("link", { name: /Katalog szpitali/ })).toHaveAttribute("href", "/szpitale");
    expect(within(paths).queryByRole("link", { name: "Eksplorator szpitali" })).not.toBeInTheDocument();
    expect(within(paths).getByRole("link", { name: /Otwórz eksplorator/ })).toHaveAttribute("href", "/analizy");
    expect(within(paths).getByRole("link", { name: "Porównanie z podobnymi" })).toHaveAttribute("href", "/szpitale/eksplorator?hv=c");
    expect(within(paths).getByRole("link", { name: "Największe zmiany" })).toHaveAttribute("href", "/jgp?sort=zmiana");
    expect(within(paths).getByRole("link", { name: "Gdzie" })).toHaveAttribute("href", "/analizy?t=g");
  });

  it("finanse: sekcja z dwiema kartami po sekcji szpitali; bez danych finansów sekcji nie ma", () => {
    const finance = {
      years: [{ year: "2024", net: 490_000_000, debt: 30_000_000_000, count: 545, lossShare: 0.5 }, { year: "2025", net: -1_900_000_000, debt: 36_900_000_000, count: 520, lossShare: 0.55 }],
    };
    render(<HomePage highlights={highlights} stats={stats} hospitals={hospitals} finance={finance} />);
    const section = screen.getByRole("region", { name: "Ile tracą szpitale." });
    expect(document.getElementById("szpitale")!.nextElementSibling).toBe(section);
    const cards = within(section).getAllByRole("article");
    expect(cards.map((card) => card.querySelector("h3")?.textContent)).toEqual(["Ile szpitali kończy rok ze stratą?", "Czy zadłużenie szpitali rośnie?"]);
    expect(cards[0]).toHaveTextContent("55% szpitali* ma stratę netto w 2025 r.");
    expect(cards[1]).toHaveTextContent("Zobowiązania szpitali* razem: 36,9 mld zł na koniec 2025 r. Na koniec 2024 r.: 30,0 mld zł.");
    expect(cards[1]).toHaveTextContent("520 sprawozdań");
    // Bez stopki źródła i bez liczby „tych samych” szpitali; przypis pod kartami wyjaśnia różną liczbę placówek w latach.
    expect(section).not.toHaveTextContent("Sprawozdania finansowe z KRS");
    expect(section).not.toHaveTextContent("Te same");
    expect(section).toHaveTextContent("* Każdy rok liczy szpitale, które opublikowały sprawozdanie");
    expect(within(cards[1]).getByRole("link", { name: /Finanse szpitali/ })).toHaveAttribute("href", "/finanse#finanse-zadluzenie-karta");
    expect(within(cards[0]).getByRole("link", { name: /Finanse szpitali/ })).toHaveAttribute("href", "/finanse#finanse-straty-karta");
    cleanup();
    renderHome();
    expect(screen.queryByRole("region", { name: "Ile tracą szpitale." })).not.toBeInTheDocument();
  });

  it("pokazuje w „Liczbach” dwa wykresy: hospitalizacje w latach i najczęstsze grupy", () => {
    renderHome();
    const data = screen.getByRole("region", { name: "Liczby, które warto znać." });
    expect(within(data).getAllByRole("article").map((card) => card.querySelector("h3")?.textContent)).toEqual([
      "Ile hospitalizacji JGP rozlicza NFZ w roku?",
      "Które grupy JGP są najczęstsze?",
    ]);
    const years = within(data).getByRole("article", { name: "Ile hospitalizacji JGP rozlicza NFZ w roku?" });
    expect(years).toHaveTextContent("6,0 mln w 2025 r. (+1,7% r/r)");
    expect(within(years).getByRole("img", { name: /2024 — 5,9 mln, 2025 — 6,0 mln/ })).toBeInTheDocument();
    expect(within(years).getByRole("link", { name: /Hospitalizacje w Polsce/ })).toHaveAttribute("href", "/hospitalizacje");
    for (const card of within(data).getAllByRole("article")) expect(card).toHaveTextContent("Szacunek");
  });

  it("linkuje najczęstsze grupy do kart grup, z nazwami w formie zdania", () => {
    renderHome();
    const groups = screen.getByRole("article", { name: "Które grupy JGP są najczęstsze?" });
    const b19g = within(groups).getByRole("link", { name: /B19G/ });
    expect(b19g).toHaveAttribute("href", "/jgp/B19G");
    expect(b19g).toHaveTextContent("B19G Usunięcie zaćmy - kategoria II341 910");
    expect(within(groups).getByRole("link", { name: /Katalog grup JGP/ })).toHaveAttribute("href", "/jgp");
  });

  it("bez mapy wprowadza do szpitali publicznych wykresem łóżek", () => {
    renderHome();
    const section = screen.getByRole("region", { name: "Jak wyglądają szpitale." });
    const beds = within(section).getByRole("article", { name: "Jakiej wielkości są szpitale?" });
    expect(beds).toHaveTextContent("833 świadczeniodawców");
    expect(beds).toHaveTextContent("Mediana szpitali z łóżkami: 117. 121 placówek nie ma łóżek w RPWDL");
    expect(beds).toHaveTextContent("249 oddziałów ratunkowych (SOR) działa w 243 podmiotach.");
    expect(within(beds).getByRole("img", { name: /Placówki według liczby łóżek: bez łóżek — 121, 1–99 — 310/ })).toBeInTheDocument();
    expect(within(beds).getByRole("link", { name: /Znajdź szpital/ })).toHaveAttribute("href", "/szpitale");
    expect(beds).not.toHaveTextContent("Szacunek");

    // Bez karty finansów na stronie głównej (wynik finansowy jest na karcie szpitala).
    expect(within(section).getAllByRole("article")).toHaveLength(1);
  });

  it("z mapą szpitali: tekst po lewej, duża mapa po prawej (bez dymków i interakcji), bez kart wykresów", () => {
    const hospitalMap: HospitalMapStats = {
      year: "2025",
      viewBox: [100, 100],
      regions: ["M0 0h10v10z", "M20 20h10v10z"],
      dots: [[5, 5, 2, 0], [25, 25, 3.5, 1]],
      hospitals: 905,
      inPsz: 574,
      missing: 3,
    };
    render(<HomePage highlights={highlights} stats={stats} hospitals={hospitals} hospitalMap={hospitalMap} />);
    const section = screen.getByRole("region", { name: "Jak wyglądają szpitale." });
    expect(within(section).queryByRole("article", { name: "Jakiej wielkości są szpitale?" })).not.toBeInTheDocument();
    expect(section).toHaveTextContent("Na mapie: każdy szpital z hospitalizacjami w 2025 r., w mieście siedziby.");
    expect(section).toHaveTextContent("Szpitale905");
    expect(section).toHaveTextContent("W sieci PSZ574");
    expect(section).toHaveTextContent("Oddziały SOR249");
    const map = within(section).getByRole("img", { name: "Mapa szpitali z hospitalizacjami w 2025 r.: 905 szpitali, w tym 574 w sieci szpitali (PSZ)" });
    // Mapa obok tekstu (ten sam wiersz), nie w karcie.
    expect(map.closest("article")).toBeNull();
    expect(map.parentElement).toContainElement(screen.getByRole("heading", { name: "Jak wyglądają szpitale." }));
    expect(map.querySelectorAll("path")).toHaveLength(2);
    const dots = [...map.querySelectorAll("circle")];
    expect(dots.map((dot) => [dot.getAttribute("cx"), dot.getAttribute("cy"), dot.getAttribute("r")])).toEqual([["5", "5", "2"], ["25", "25", "3.5"]]);
    // Obraz statyczny: bez fokusu, ról przycisków, linków i dymków (<title>).
    expect(map.querySelectorAll("[tabindex], [role=button], a, title")).toHaveLength(0);
    expect(within(section).getByRole("link", { name: /Mapa i katalog szpitali/ })).toHaveAttribute("href", "/szpitale");
    // Bez karty finansów i bez histogramu łóżek: sama mapa z tekstem.
    expect(within(section).queryAllByRole("article")).toHaveLength(0);
  });

  it("pokazuje porównanie placówek na przykładzie szpitala i jego par klasy A", () => {
    renderHome();
    const section = screen.getByRole("region", { name: "Szpital na tle podobnych." });
    expect(section).toHaveTextContent("Pary klasy A5056");
    expect(section).toHaveTextContent("Szpitale z parą A452");
    const card = within(section).getByRole("article", { name: "Które szpitale są najbardziej podobne?" });
    expect(card).toHaveTextContent("SZPITAL W NOWEJ SOLI: 40 par klasy A. Poniżej 1 najbliższych.");
    // Szpital bez karty: wiersz bez linku.
    expect(within(card).getByText("SZPITAL W OSTROŁĘCE")).toBeInTheDocument();
    expect(within(card).queryByRole("link", { name: /SZPITAL W OSTROŁĘCE/ })).not.toBeInTheDocument();
    expect(within(section).getByRole("link", { name: /Porównaj przykładowy szpital/ })).toHaveAttribute("href", "/szpitale/eksplorator?hospital=04%7C9251723350&hv=c");
  });

  it("pomija przykład porównania bez danych", () => {
    renderHome({}, { comparison: { pairsA: 0, hospitalsWithPeers: 0, example: null } });
    expect(screen.queryByRole("region", { name: "Szpital na tle podobnych." })).not.toBeInTheDocument();
  });

  it("pokazuje dostęp do oddziałów: odsetek pacjentów z daleka według oddziału, wiersz prowadzi do mapy oddziału", () => {
    const wardMap: WardHomeStats = { year: 2025, farLimit: 45, wards: [
      { ward: "neurochirurgia", label: "Neurochirurgia", href: "/szpitale/mapa?oddzial=neurochirurgia", facilities: 86, mean: 33.4, farShare: 28.8 },
      { ward: "interna", label: "Choroby wewnętrzne", href: "/szpitale/mapa?oddzial=interna", facilities: 476, mean: 12.3, farShare: 0.3 },
    ] };
    render(<HomePage highlights={highlights} stats={stats} hospitals={hospitals} wardMap={wardMap} />);
    const section = screen.getByRole("region", { name: "Jak daleko do oddziału." });
    expect(section).toHaveTextContent("Rodzaje oddziałów2");
    expect(section).toHaveTextContent("Ponad 45 min · neurochirurgia28,8%");
    const card = within(section).getByRole("article", { name: "Ilu pacjentów ma ponad 45 min do oddziału?" });
    expect(card).toHaveTextContent("średnio 33,4 min");
    const rows = within(card).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Neurochirurgia śr. 33,4 min28,8%", "Choroby wewnętrzne śr. 12,3 min0,3%"]);
    // Bez plakietki „Szacunek” i bez źródła w stopce.
    expect(card).not.toHaveTextContent("Szacunek");
    expect(card).not.toHaveTextContent("OpenStreetMap");
    expect(within(rows[1]).getByRole("link")).toHaveAttribute("href", "/szpitale/mapa?oddzial=interna");
    expect(within(section).getByRole("link", { name: /Otwórz mapę oddziałów/ })).toHaveAttribute("href", "/szpitale/mapa");
  });

  it("bez danych mapy oddziałów nie ma sekcji dostępu", () => {
    renderHome();
    expect(screen.queryByRole("region", { name: "Jak daleko do oddziału." })).not.toBeInTheDocument();
  });

  it("pokazuje działy portalu; wyceny JGP jako planowane, bez linku", () => {
    renderHome();
    const sections = screen.getByRole("region", { name: "Wszystkie działy." });
    expect(within(sections).getByRole("link", { name: "Hospitalizacje w Polsce" })).toHaveAttribute("href", "/hospitalizacje");
    expect(within(sections).getByRole("link", { name: "Przeglądaj grupy JGP" })).toHaveAttribute("href", "/jgp");
    expect(within(sections).getByRole("link", { name: "Otwórz eksplorator" })).toHaveAttribute("href", "/analizy");
    expect(within(sections).getByRole("link", { name: "Znajdź szpital" })).toHaveAttribute("href", "/szpitale");
    expect(within(sections).getByRole("link", { name: "Porównaj szpitale" })).toHaveAttribute("href", "/szpitale/eksplorator?hv=c");
    expect(within(sections).getByRole("link", { name: "Otwórz mapę oddziałów" })).toHaveAttribute("href", "/szpitale/mapa");
    expect(within(sections).getByRole("link", { name: "Czytaj artykuły" })).toHaveAttribute("href", "/artykuly");
    for (const name of ["Wyceny JGP"]) {
      const tile = within(sections).getByRole("article", { name: `${name} — planowane` });
      expect(tile).toHaveTextContent("Planowane");
      expect(within(tile).queryByRole("link")).not.toBeInTheDocument();
    }
  });

  it("nie linkuje do zewnętrznych stron (stopka portalu jest w układzie, nie w stronie głównej)", () => {
    renderHome();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href") ?? "");
    expect(hrefs.filter((href) => href.startsWith("http"))).toEqual([]);
    expect(hrefs.filter((href) => href.startsWith("/porownaj"))).toEqual([]);
  });
});
