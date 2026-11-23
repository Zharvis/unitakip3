import { describe, expect, it } from "vitest";
import { swipeDismisses } from "@/lib/swipe";

describe("swipeDismisses", () => {
  it("dismisses a slow drag that goes far enough down", () => {
    expect(swipeDismisses({ dy: 100, ms: 800 })).toBe(true);
    expect(swipeDismisses({ dy: 60, ms: 800 })).toBe(false);
  });

  it("dismisses a quick flick down even when it is short", () => {
    expect(swipeDismisses({ dy: 40, ms: 60 })).toBe(true);
  });

  it("ignores a tap-sized wobble, however quick", () => {
    expect(swipeDismisses({ dy: 8, ms: 5 })).toBe(false);
  });

  it("never dismisses on an upward swipe", () => {
    expect(swipeDismisses({ dy: -200, ms: 60 })).toBe(false);
  });
});
