/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WardMapMethod } from "@/components/wardMap/WardMapMethod";

afterEach(() => { cleanup(); window.location.hash = ""; });

describe("opis metody mapy oddziałów", () => {
  it("jest zwinięty; mówi, że szczyt to szacunek, i podaje źródła oraz ograniczenia", () => {
    const { container } = render(<WardMapMethod year={2025} />);
    const box = container.querySelector("details")!;
    expect(box.open).toBe(false);
    expect(screen.getByText("Jak to liczymy")).toBeInTheDocument();
    for (const text of ["Szczyt to szacunek, nie pomiar", "TomTom", "GDDKiA", "RPWDL", "OSRM", "Oddział rozpoznajemy po kodzie", "co najmniej 5% przyjęć nagłych", "3 × 3 km", "wolne miejsca"]) expect(box.textContent).toContain(text);
    expect(box.textContent).toContain("ok. 55%");
  });
  it("link z kotwicą #metoda otwiera opis", () => {
    window.location.hash = "#metoda";
    const { container } = render(<WardMapMethod year={2025} />);
    expect(container.querySelector("details")!.open).toBe(true);
  });
});
