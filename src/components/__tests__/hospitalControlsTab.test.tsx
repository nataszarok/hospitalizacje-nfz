/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { describe, expect, it } from "vitest";
import { HospitalControlsTab } from "@/components/hospitals/HospitalControlsTab";
import { hospitalControls } from "@/lib/hospitalControls";
import { hospitalControlsFixture } from "@/lib/__tests__/fixtures/controlsFixture";

window.matchMedia ??= ((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as typeof window.matchMedia;

describe("HospitalControlsTab", () => {
  it("lista kontroli: skutki, szacunek z linkami do grup JGP, uwaga przy kontroli bez grup JGP", () => {
    const data = hospitalControls(hospitalControlsFixture, "16|111")!;
    render(<MantineProvider><HospitalControlsTab controls={data} /></MantineProvider>);
    expect(screen.getByRole("heading", { name: /Ile kontroli i za ile/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Neurochirurgia" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "H52" }).getAttribute("href")).toBe("/jgp/H52");
    expect(screen.getByText(/Opis kontroli nie wymienia grup JGP/)).toBeTruthy();
    expect(screen.getByText(/bez kwot za 2018 r\./)).toBeTruthy();
    // Udział skutków w kwocie sprawdzanych grup: 7 mln / 25 mln.
    expect(screen.getAllByText("28%").length).toBeGreaterThan(0);
  });
});
