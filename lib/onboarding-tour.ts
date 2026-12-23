// The onboarding tour (see docs/CONTEXT.md, "Onboarding"): which parts of the shell the welcome
// dialog points at, in order. The shell marks each part with `data-tour="<target>"`; the tab bar,
// rail and sidebar are all in the page at once and CSS hides two of them, so the target depends on
// which layout is showing.
import type { Shell } from "@/lib/module-manifest";

/** How the shell is laid out: phone tab bar (< md), mini rail (md..xl, or folded), or full sidebar. */
export type TourLayout = "phone" | "rail" | "sidebar";

/** One step of the tour; its text is `onboarding.stops.<stop>`. */
export type TourStop = { stop: "nav" | "search" | "bell" | "account"; target: string };

/** Search lives in the sidebar's top row, the rail's search icon, or (on a phone) Home's header icon. */
const SEARCH_TARGET = { sidebar: "search-row", rail: "search-rail", phone: "search-icon" } as const;

/** The shells with a tour: Guests get none (ADR 0021). */
export type TourShell = Exclude<Shell, "guest">;

export function tourStops(shell: TourShell, layout: TourLayout): TourStop[] {
  // A Student account has no search, and its pages all sit in its own nav (ADR 0012).
  const staffOnly: TourStop[] = shell === "staff" ? [{ stop: "search", target: SEARCH_TARGET[layout] }] : [];
  return [
    { stop: "nav", target: `nav-${layout}` },
    ...staffOnly,
    { stop: "bell", target: "bell" },
    { stop: "account", target: "account" },
  ];
}
