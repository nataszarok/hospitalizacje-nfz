/** @vitest-environment jsdom */

import "@testing-library/jest-dom/vitest";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Dialog } from "@/components/portal/Dialog";

afterEach(cleanup);

function Opener() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return <>
    <button ref={ref} type="button" onClick={() => setOpen(true)}>Otwórz</button>
    {open ? <Dialog title="Komu szpital jest winien?" onClose={() => setOpen(false)} returnFocus={ref} footer={<span>stopka</span>}>
      <p>treść</p>
    </Dialog> : null}
  </>;
}

describe("Dialog — wspólne okno modalne", () => {
  it("tytuł, treść i stopka; fokus na „Zamknij”; strona się nie przewija", () => {
    render(<Opener />);
    fireEvent.click(screen.getByRole("button", { name: "Otwórz" }));
    const dialog = screen.getByRole("dialog", { name: "Komu szpital jest winien?" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent("treść");
    expect(dialog).toHaveTextContent("stopka");
    expect(screen.getByRole("button", { name: "Zamknij" })).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("Esc, „Zamknij” i tło zamykają; fokus wraca na `returnFocus`", () => {
    render(<Opener />);
    const opener = screen.getByRole("button", { name: "Otwórz" });
    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(opener);
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
