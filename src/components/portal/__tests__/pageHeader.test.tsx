/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { PageHeader } from "@/components/portal/PageHeader";

afterEach(cleanup);

describe("nagłówek strony: liczby", () => {
  it("boks: etykieta, wartość, dopisek; wiersz „po zmianie” pod wartością pierwotną", () => {
    const { container } = render(<PageHeader eyebrow="Mapa" title="Oddziały" kpis={[
      { label: "Średni dojazd", value: "20,4 min", note: "do najbliższej placówki", change: "po zmianie: 20,5 min (+0,1)" },
      { label: "Placówki", value: "210", note: "z hospitalizacjami w 2025" },
    ]} />);
    const boxes = [...container.querySelectorAll("dl > div")];
    expect(boxes[0].querySelector("dd")).toHaveTextContent("20,4 min");
    expect(boxes[0].querySelector("strong")).toHaveTextContent("po zmianie: 20,5 min (+0,1)");
    expect(boxes[0].textContent).toBe("Średni dojazd20,4 minpo zmianie: 20,5 min (+0,1)do najbliższej placówki");
    expect(boxes[1].querySelector("strong")).toBeNull();
  });
});
