// The onboarding tour (see docs/CONTEXT.md, "Onboarding"): which parts of the shell the welcome
// dialog points at, in order. The shell marks each part with `data-tour="<target>"`; the dock, rail
// and sidebar are all in the page at once and CSS hides two of them, so the target depends on
// which layout is showing.
import type { Shell } from "@/lib/module-manifest";

/** How the shell is laid out: phone dock (< md), mini rail (md..xl, or folded), or full sidebar. */
export type TourLayout = "phone" | "rail" | "sidebar";

/** One step of the tour; its text is `onboarding.stops.<stop>`. */
export type TourStop = { stop: "nav" | "apps" | "search" | "bell" | "account"; target: string };

export function tourStops(shell: Shell, layout: TourLayout): TourStop[] {
  // Phones keep the App Switcher in the dock and fold search into a top-bar icon.
  const phone = layout === "phone";
  // A Student account has no search, and its pages all sit in its own nav (ADR 0012).
  const staffOnly: TourStop[] =
    shell === "staff"
      ? [
          { stop: "apps", target: phone ? "apps-dock" : "apps-top" },
          { stop: "search", target: phone ? "search-icon" : "search-top" },
        ]
      : [];
  return [
    { stop: "nav", target: `nav-${layout}` },
    ...staffOnly,
    { stop: "bell", target: "bell" },
    { stop: "account", target: "account" },
  ];
}
