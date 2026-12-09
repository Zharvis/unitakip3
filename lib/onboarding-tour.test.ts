import { describe, expect, it } from "vitest";
import { tourStops } from "@/lib/onboarding-tour";

describe("tourStops", () => {
  it.each([
    {
      shell: "staff",
      layout: "sidebar",
      stops: [
        { stop: "nav", target: "nav-sidebar" },
        { stop: "apps", target: "apps-top" },
        { stop: "search", target: "search-top" },
        { stop: "bell", target: "bell" },
        { stop: "account", target: "account" },
      ],
    },
    {
      shell: "staff",
      layout: "phone",
      stops: [
        { stop: "nav", target: "nav-phone" },
        { stop: "apps", target: "apps-dock" },
        { stop: "search", target: "search-icon" },
        { stop: "bell", target: "bell" },
        { stop: "account", target: "account" },
      ],
    },
    {
      shell: "student",
      layout: "rail",
      stops: [
        { stop: "nav", target: "nav-rail" },
        { stop: "bell", target: "bell" },
        { stop: "account", target: "account" },
      ],
    },
  ] as const)("points $shell on the $layout layout at what that layout shows", ({ shell, layout, stops }) => {
    expect(tourStops(shell, layout)).toEqual(stops);
  });
});
