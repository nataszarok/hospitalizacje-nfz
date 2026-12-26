/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ChartTooltip, TooltipCompareTable, TooltipHead, TooltipKeyValue, TooltipNote, TooltipSection } from "@/components/ChartTooltip";

afterEach(cleanup);

function setup() {
  const container = createRef<HTMLDivElement>();
  const anchor = { left: 100, top: 100, width: 10, height: 10 };
  render(<div ref={container}>
    <ChartTooltip anchor={anchor} container={container}>
      <TooltipHead title="Szpital Wojewódzki" context="Kraków · Małopolskie · E53G" />
      <TooltipKeyValue label="Śmiertelność" value="12,4%" delta="+5,7 pp wobec grupy porównawczej" tone="up" />
      <TooltipCompareTable columns={["Ten szpital", "Podobne (12)"]} rows={[{ label: "Hospitalizacje", values: ["1 245", "980"] }]} />
      <TooltipSection title="Dane" rows={[{ label: "Zgony", value: "154", hint: "w 2025 r." }]} />
      <TooltipNote>Metoda konserwatywna.</TooltipNote>
    </ChartTooltip>
  </div>);
  return screen.getByRole("tooltip");
}

describe("ChartTooltip — dymek rozszerzony", () => {
  it("pokazuje nazwę, kontekst, wartość kluczową z różnicą, tabelę porównania, sekcję i przypis", () => {
    const tooltip = setup();
    expect(tooltip).toHaveTextContent("Szpital Wojewódzki");
    expect(tooltip).toHaveTextContent("Kraków · Małopolskie · E53G");
    expect(tooltip).toHaveTextContent("12,4%");
    expect(tooltip).toHaveTextContent("+5,7 pp wobec grupy porównawczej");
    const table = within(tooltip).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Podobne (12)" })).toBeInTheDocument();
    expect(within(table).getByRole("rowheader", { name: "Hospitalizacje" })).toBeInTheDocument();
    expect(tooltip).toHaveTextContent("Zgony");
    expect(tooltip).toHaveTextContent("Metoda konserwatywna.");
  });

  it("po pomiarze ustawia pozycję i stronę z funkcji placeTooltip (obok obiektu, nie na nim)", () => {
    const tooltip = setup();
    expect(tooltip.dataset.ready).toBe("true");
    expect(tooltip.dataset.placement).toBe("right");
    // Prawa krawędź obiektu (110 px) + strefa ochronna 12 px.
    expect(tooltip.style.left).toBe("122px");
  });
});

describe("ChartTooltip — dymek przypięty", () => {
  it("`interactive` dodaje klasę, która przepuszcza kliknięcia do treści (link); domyślnie bez niej", () => {
    const container = createRef<HTMLDivElement>();
    const anchor = { left: 100, top: 100, width: 10, height: 10 };
    const { rerender } = render(<div ref={container}><ChartTooltip anchor={anchor} container={container}><a href="/x">Karta</a></ChartTooltip></div>);
    const base = screen.getByRole("tooltip").className.split(" ").filter(Boolean).length;
    rerender(<div ref={container}><ChartTooltip anchor={anchor} container={container} interactive><a href="/x">Karta</a></ChartTooltip></div>);
    expect(screen.getByRole("tooltip").className.split(" ").filter(Boolean).length).toBe(base + 1);
  });

  it("kliknięcie gdziekolwiek na stronie i Esc zamykają; kliknięcie w dymku i w jego wykresie — nie", () => {
    const container = createRef<HTMLDivElement>(), source = createRef<HTMLDivElement>(), onClose = vi.fn();
    const page = (interactive: boolean) => <div>
      <button type="button" onClick={(event) => event.stopPropagation()}>Poza</button>
      <div ref={container}>
        <div ref={source}>Mapa</div><p>Legenda</p>
        <ChartTooltip anchor={{ left: 100, top: 100, width: 10, height: 10 }} container={container} source={source} interactive={interactive} onClose={onClose}><b>Treść</b></ChartTooltip>
      </div>
    </div>;
    const { rerender } = render(page(true));
    fireEvent.click(screen.getByText("Treść")); fireEvent.click(screen.getByText("Mapa"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Poza")); fireEvent.click(screen.getByText("Legenda")); fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(3);
    // Dymek najechania zamyka wykres, nie kliknięcie.
    rerender(page(false));
    fireEvent.click(screen.getByText("Poza"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
