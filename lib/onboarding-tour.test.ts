import { describe, expect, it } from "vitest";
import { tourStops } from "@/lib/onboarding-tour";

describe("tourStops", () => {
  it.each([
    {
      shell: "staff",
      layout: "sidebar",
      stops: [
        { stop: "nav", target: "nav-sidebar" },
        { stop: "search", target: "search-row" },
        { stop: "bell", target: "bell" },
        { stop: "account", target: "account" },
      ],
    },
    {
      shell: "staff",
      layout: "phone",
      stops: [
        { stop: "nav", target: "nav-phone" },
        { stop: "search", target: "search-icon" },
        { stop: "bell", target: "bell" },
        { stop: "account", target: "account" },
      ],
    },
    {
      shell: "staff",
      layout: "rail",
      stops: [
        { stop: "nav", target: "nav-rail" },
        { stop: "search", target: "search-rail" },
        { stop: "bell", target: "bell" },
        { stop: "account", target: "account" },
      ],
    },
    {
      shell: "student",
      layout: "phone",
      stops: [
        { stop: "nav", target: "nav-phone" },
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
