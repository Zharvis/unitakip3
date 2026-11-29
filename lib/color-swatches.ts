/**
 * Curated 16-colour Channel B OKLCH swatch palette for Locations, Groups/Clubs, and Attendance Marks.
 * Every swatch stays strictly inside sRGB gamut and is ordered in a 4×4 spectrum grid (neutrals &
 * blues, teals & greens, yellows & warms, reds & purples). Channel B CSS rules still clamp any
 * custom hex in OKLCH to preserve WCAG AA contrast across light and dark modes.
 */
export const CHANNEL_B_SWATCHES = [
  { id: "slate", hex: "#717171" },
  { id: "indigo", hex: "#5467bc" },
  { id: "blue", hex: "#2e76b4" },
  { id: "sky", hex: "#2187a4" },
  { id: "teal", hex: "#068683" },
  { id: "emerald", hex: "#248860" },
  { id: "green", hex: "#4b853e" },
  { id: "lime", hex: "#7a892a" },
  { id: "yellow", hex: "#d9b40d", bright: true },
  { id: "amber", hex: "#b57712" },
  { id: "orange", hex: "#b65928" },
  { id: "brown", hex: "#82583e" },
  { id: "red", hex: "#b94644" },
  { id: "rose", hex: "#ad4b71" },
  { id: "pink", hex: "#9f549a" },
  { id: "violet", hex: "#7e5db1" },
] as const;

export type SwatchId = (typeof CHANNEL_B_SWATCHES)[number]["id"];

export const DEFAULT_LOCATION_COLOR = "#2e76b4";
export const DEFAULT_GROUP_COLOR = "#4b853e";
export const DEFAULT_MARK_COLOR = "#717171";
