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
});
