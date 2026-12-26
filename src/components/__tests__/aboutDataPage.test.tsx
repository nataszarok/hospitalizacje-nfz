/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { AboutDataPage } from "@/components/about/AboutDataPage";
import { CONTENT_LICENSE, LICENSE_ANCHOR, LICENSE_ATTRIBUTION, LICENSE_EXCEPTIONS } from "@/lib/license";

afterEach(cleanup);

describe("AboutDataPage", () => {
  it("podaje zakres lat z danych i linkuje źródło oraz moduły", () => {
    render(<AboutDataPage yearFrom="2024" yearTo="2025" />);
    expect(screen.getByRole("heading", { level: 1, name: "O danych" })).toBeInTheDocument();
    expect(screen.getByText(/lata 2024–2025/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /zbiór danych o hospitalizacjach/ })).toHaveAttribute("href", expect.stringContaining("dane.gov.pl"));
    expect(screen.getByRole("link", { name: "Przejdź do analiz →" })).toHaveAttribute("href", "/analizy");
    expect(screen.getByRole("link", { name: "Szpitale →" })).toHaveAttribute("href", "/szpitale");
  });

  it("dla jednego roku pokazuje sam rok", () => {
    render(<AboutDataPage yearFrom="2025" yearTo="2025" />);
    expect(screen.getByText(/lata 2025\./)).toBeInTheDocument();
  });

  it("sekcja Licencja: kotwica, link do licencji, podpis źródła i wszystkie wyjątki", () => {
    render(<AboutDataPage yearFrom="2025" yearTo="2025" />);
    const section = screen.getByRole("region", { name: "Licencja" });
    expect(section).toHaveAttribute("id", LICENSE_ANCHOR);
    expect(section).toHaveTextContent("chyba że napisano inaczej");
    expect(section).toHaveTextContent(LICENSE_ATTRIBUTION);
    expect(within(section).getByRole("link", { name: /CC BY 4\.0/ })).toHaveAttribute("href", CONTENT_LICENSE.href);
    for (const { title, link } of LICENSE_EXCEPTIONS) {
      expect(within(section).getByText(`${title}:`)).toBeInTheDocument();
      if (link) expect(within(section).getByRole("link", { name: link.label })).toHaveAttribute("href", link.href);
    }
  });

  it("Mapa oddziałów: oddziały z kodami i liczbą placówek, grupy JGP zakresów, decyzje do sprawdzenia", () => {
    const rules = [{ ward: "neurochirurgia", label: "Neurochirurgia", codes: ["4570"], withWard: 78, without: 185, scopes: [{ label: "Zabiegi na mózgu", jgp: ["A11", "A12"] }] }];
    render(<AboutDataPage yearFrom="2025" yearTo="2025" wardRules={{ rules, year: 2025 }} />);
    const section = screen.getByRole("region", { name: "Mapa oddziałów: które oddziały liczymy" });
    expect(section).toHaveAttribute("id", "mapa-oddzialow");
    expect(within(section).getByRole("row", { name: "Neurochirurgia 4570 78 185" })).toBeInTheDocument();
    expect(section).toHaveTextContent("Neurochirurgia, Zabiegi na mózgu: A11, A12.");
    expect(within(section).getByRole("heading", { name: "Do sprawdzenia" })).toBeInTheDocument();
  });
});
