/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { switchLayout } from "@/lib/viewSwitch";

afterEach(() => {
  vi.unstubAllGlobals();
  delete (document as { startViewTransition?: unknown }).startViewTransition;
  document.documentElement.removeAttribute("data-view-switch");
});

describe("switchLayout", () => {
  it("zmienia układ w jednym przejściu strony, wraca na górę bez płynnego przewijania i zdejmuje znacznik", async () => {
    const scrollTo = vi.fn(); vi.stubGlobal("scrollTo", scrollTo);
    const start = vi.fn((update: () => void) => { update(); return { finished: Promise.resolve() }; });
    (document as { startViewTransition?: unknown }).startViewTransition = start;
    const update = vi.fn(() => expect(document.documentElement).toHaveProperty("dataset.viewSwitch", ""));
    switchLayout(update);
    expect(start).toHaveBeenCalledOnce(); expect(update).toHaveBeenCalledOnce();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    await Promise.resolve(); await Promise.resolve();
    expect(document.documentElement.hasAttribute("data-view-switch")).toBe(false);
  });
  it("bez View Transitions albo przy ograniczonym ruchu zmiana jest natychmiastowa", () => {
    vi.stubGlobal("scrollTo", vi.fn());
    const update = vi.fn(); switchLayout(update);
    expect(update).toHaveBeenCalledOnce();
    const start = vi.fn(); (document as { startViewTransition?: unknown }).startViewTransition = start;
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    switchLayout(update);
    expect(start).not.toHaveBeenCalled(); expect(update).toHaveBeenCalledTimes(2);
  });
});
