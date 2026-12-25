/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FinanceRidge } from "@/components/finance/FinanceRidge";

afterEach(cleanup);

const points = [0.2, 0.4, 0.5, 0.5, 0.6, 0.8].map((value, i) => ({ key: String(i), name: `Szpital ${i}`, value, context: "I stopnia", href: i === 0 ? "/szpitale/0-07" : null }));
const pct = (v: number) => `${Math.round(v * 100)}%`;

describe("FinanceRidge", () => {
  it("kropka na obiekt, mediana kropkowana z podpisem, wybrany obiekt z podpisem w kolorze sygnału", () => {
    const { container } = render(<FinanceRidge points={points} label="Rozkład" valueLabel="Udział" format={pct} own={{ value: 0.7, label: "ten szpital" }} />);
    expect(screen.getByRole("img", { name: "Rozkład" })).toBeInTheDocument();
    // 6 kropek obiektów + 2 kropki szpitala (na zboczu i w pasku).
    expect(container.querySelectorAll("circle")).toHaveLength(8);
    expect(screen.getByText("mediana: 50%")).toBeInTheDocument();
    expect(screen.getByText("ten szpital 70%")).toBeInTheDocument();
  });

  it("kliknięcie przypina dymek najbliższego obiektu z linkiem do karty", () => {
    render(<FinanceRidge points={points} label="Rozkład" valueLabel="Udział" format={pct} />);
    // Szerokość 600 px, margines 10 px: kliknięcie przy lewej krawędzi trafia w najmniejszą wartość.
    fireEvent.click(screen.getByRole("img", { name: "Rozkład" }), { clientX: 12, clientY: 100 });
    expect(screen.getByText("Szpital 0")).toBeInTheDocument();
    expect(screen.getByText(/Udział:/)).toHaveTextContent("Udział: 20%");
    expect(screen.getByRole("link", { name: "Karta szpitala →" })).toHaveAttribute("href", "/szpitale/0-07");
  });

  it("szeroka oś: gdy krok daje mniej niż 4 podpisy, podziałka jest gęstsza", () => {
    render(<FinanceRidge points={points} label="Rozkład" valueLabel="Udział" format={pct} domain={[0.006, 1.45]} />);
    // Krok 0,5 dałby tylko 50% i 100%; gęstsza podziałka: co 20%.
    const ticks = [...screen.getByRole("img", { name: "Rozkład" }).querySelectorAll("text")].map((t) => t.textContent).filter((t) => /^\d+%$/.test(t ?? ""));
    expect(ticks).toEqual(["20%", "40%", "60%", "80%", "100%", "120%", "140%"]);
  });
});
