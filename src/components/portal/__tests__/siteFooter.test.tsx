/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { SiteFooter } from "@/components/portal/SiteFooter";
import { CONTENT_LICENSE } from "@/lib/license";
import { SITE_SOCIAL } from "@/lib/site";

afterEach(cleanup);

describe("SiteFooter", () => {
  it("ma kolumny Serwis, Projekt i Społeczność; Projekt prowadzi do O danych i kodu źródłowego", () => {
    render(<SiteFooter />);
    for (const name of ["Serwis", "Projekt", "Społeczność"]) expect(screen.getByRole("navigation", { name })).toBeInTheDocument();
    const project = screen.getByRole("navigation", { name: "Projekt" });
    expect(within(project).getByRole("link", { name: "O danych" })).toHaveAttribute("href", "/o-danych");
    expect(within(project).getByRole("link", { name: SITE_SOCIAL.github.label })).toHaveAttribute("href", SITE_SOCIAL.github.href);
  });

  it("linki do X, YouTube, GitHuba i Suppi otwierają się w nowej karcie bez przekazania okna", () => {
    render(<SiteFooter />);
    for (const { label, href } of [SITE_SOCIAL.x, SITE_SOCIAL.youtube, SITE_SOCIAL.github, SITE_SOCIAL.suppi]) {
      const link = screen.getByRole("link", { name: label });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("kolumna Społeczność prowadzi do X, YouTube i Suppi", () => {
    render(<SiteFooter />);
    const community = screen.getByRole("navigation", { name: "Społeczność" });
    expect(within(community).getAllByRole("link").map((link) => link.getAttribute("href")))
      .toEqual([SITE_SOCIAL.x.href, SITE_SOCIAL.youtube.href, SITE_SOCIAL.suppi.href]);
  });

  it("podaje licencję danych z zastrzeżeniem i linkiem do wyjątków", () => {
    render(<SiteFooter />);
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Dane i opracowania: CC BY 4.0, chyba że napisano inaczej.");
    expect(screen.getByRole("link", { name: CONTENT_LICENSE.name })).toHaveAttribute("href", CONTENT_LICENSE.href);
    expect(screen.getByRole("link", { name: "Zasady i wyjątki" })).toHaveAttribute("href", "/o-danych#licencja");
  });

  it("linki wewnętrzne nie otwierają nowej karty", () => {
    render(<SiteFooter />);
    const internal = screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("/"));
    expect(internal.length).toBeGreaterThan(0);
    for (const link of internal) expect(link).not.toHaveAttribute("target");
  });
});
