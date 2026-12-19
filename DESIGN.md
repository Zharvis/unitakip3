---
name: unitakip
description: Staff app showing where every student is, laid out as a seating plan of tinted rooms and white name cards.
colors:
  pine: "#2f5c47"
  pine-hover: "#214937"
  pine-link: "#366951"
  on-pine: "#ffffff"
  pine-soft: "#ddf0e6"
  pine-soft-hover: "#c3e2d1"
  pine-subtle: "#f0f9f4"
  pine-border: "#9cccb3"
  live: "#71e596"
  ground: "#f8f8f8"
  chrome: "#f1f1f1"
  surface: "#ffffff"
  surface-hover: "#f4f4f4"
  sunken: "#e9e9e9"
  sunken-hover: "#dcdcdc"
  ink-strong: "#171717"
  ink: "#2a2a2a"
  mute: "#5b5b5b"
  faint: "#717171"
  line: "#e3e3e3"
  line-strong: "#cfcfcf"
  scrim: "oklch(0.15 0 0 / 0.22)"
  room-default: "#8f8f8f"
  danger: "#b12d2f"
  danger-soft: "#feeae8"
  danger-border: "#f6c0bc"
  warn: "#875b07"
  warn-soft: "#fcefd4"
  warn-border: "#edcc91"
  ok: "#31752b"
  ok-soft: "#e4f4e1"
  ok-border: "#b5dcb0"
  info: "#1b68a6"
  info-soft: "#e4f1fe"
  info-border: "#b2d4f4"
typography:
  display:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.01em"
  count:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 1
  headline:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.333
    letterSpacing: "-0.01em"
  wordmark:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.5
  body:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
    fontFeature: "\"tnum\""
  action:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.43
  name:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "0.84375rem"
    fontWeight: 600
    lineHeight: 1.4
  meta:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.33
  label:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.33
  tag:
    fontFamily: "Nunito Sans, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 700
    lineHeight: 1.45
rounded:
  card: "0.75rem"
  field: "0.75rem"
  notice: "1rem"
  room: "1.25rem"
  pill: "9999px"
spacing:
  card-gap: "8px"
  room-pad: "14px"
  panel-pad: "16px"
  section-gap: "16px"
  header-gap: "24px"
  gutter-phone: "16px"
  gutter-tablet: "24px"
  gutter-desktop: "28px"
  content-max: "90rem"
components:
  button-primary:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.on-pine}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    padding: "6px 14px"
  button-primary-hover:
    backgroundColor: "{colors.pine-hover}"
    textColor: "{colors.on-pine}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    padding: "6px 14px"
  button-ghost:
    textColor: "{colors.mute}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    padding: "6px 14px"
  button-ghost-hover:
    backgroundColor: "{colors.sunken}"
    textColor: "{colors.ink}"
  button-danger:
    textColor: "{colors.danger}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    padding: "6px 14px"
  button-danger-hover:
    backgroundColor: "{colors.danger-soft}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.field}"
    padding: "6px 12px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.room}"
    padding: "{spacing.panel-pad}"
  room:
    rounded: "{rounded.room}"
    padding: "{spacing.room-pad}"
  room-empty:
    textColor: "{colors.ink}"
    typography: "{typography.meta}"
    rounded: "{rounded.room}"
    padding: "10px 16px"
  range-track:
    backgroundColor: "{colors.line-strong}"
    rounded: "{rounded.pill}"
    height: "6px"
  range-fill:
    backgroundColor: "{colors.pine}"
    rounded: "{rounded.pill}"
    height: "6px"
  range-thumb:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    size: "20px"
  name-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.name}"
    rounded: "{rounded.card}"
    padding: "8px 12px"
  badge-neutral:
    backgroundColor: "{colors.sunken}"
    textColor: "{colors.mute}"
    typography: "{typography.tag}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
  badge-pine:
    backgroundColor: "{colors.pine-soft}"
    textColor: "{colors.pine}"
    typography: "{typography.tag}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
  badge-warn:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn}"
    typography: "{typography.tag}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
  badge-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    typography: "{typography.tag}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
  notice-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    rounded: "{rounded.notice}"
    padding: "12px 16px"
  notice-warn:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn}"
    rounded: "{rounded.notice}"
    padding: "12px 16px"
  nav-tab:
    textColor: "{colors.mute}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    padding: "6px 14px"
  nav-tab-current:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.on-pine}"
    typography: "{typography.action}"
    rounded: "{rounded.pill}"
    padding: "6px 14px"
---

# Design System: unitakip

## Overview

**Creative North Star: "Yer kartları (Place cards)"**

The house drawn as a seating plan. Every location is a softly tinted room; every student is a small white name card set inside one. Staff should see the whole house at once, find a name in one glance or one search, read why the student is there and where they go next, and trust it. The world replaced an earlier, undocumented default Tailwind slate look, and it explicitly refuses two alternatives: the generic grid of bordered white cards with a coloured top strip, and the ops or departure-board look.

The system is calm, soft and dense. A cool off-white ground, white surfaces and one pine green accent carry the shell; colour beyond that comes only from the locations and groups the users themselves define, mixed down into gentle room tints. Contrast is deliberately low and edges are soft: white objects are edged by a faint ring plus a diffuse shadow rather than a drawn line, and the top bar floats on a shadow instead of a border. One typeface (Nunito Sans) does everything, and hierarchy is built by weight much more than by size, topping out at 700. The shell is light-first; dark mode follows the operating system unless the user picks light or dark, and swaps every token, shadows included, not the structure.

Density is a requirement, not a side effect: on a desktop, every card of a roughly 50-student house fits one screen, and a duty teacher on a phone in a corridor gets the same information stacked. Nothing in the system is ornamental.

**Key Characteristics:**
- Rooms (tinted, 20px corners, no shadow) hold name cards (white, 12px corners, a soft ring-and-shadow edge that is visible at rest).
- Pine is the only shell accent; location colours appear only through room tints, room ink and dots.
- One family, Nunito Sans; rank by weight (400 to 700), few sizes, tabular numerals everywhere.
- Soft depth instead of lines: themed shadow tokens give white things, fields included, their edge; hairlines remain only inside lists and tables.
- Pills for every tab, button, chip and tag.
- Turkish-first copy, logical (start/end) sides throughout, every string from `locales/`.

## Colors

Channel A (the system palette) is a **four-layer OKLCH color system** defined as Tier 1 primitives (`--n-0`..`--n-950`, `--p-50`..`--p-950`) and Tier 2 semantic roles in `app/globals.css`. Every stop stays strictly inside sRGB gamut with chroma tapered near white and black. All other hue comes from Channel B: user-defined location and group colours, always mixed down.

### Layer 1 — True Neutral Foundation
Four true achromatic neutral background layers (`C = 0`; ~2–2.3% OKLCH lightness steps in light mode, doubled to 4–6% steps in dark mode so elevated surfaces always step lighter), two neutral border strokes, and four AA-verified text tiers — zero green tint in backgrounds or chrome:

- **Surface** (`surface`): pure white in light (`#ffffff`), lifted charcoal in dark (`L = 0.258`, `#232323`). Name cards, Cards, inputs, secondary buttons, popovers, dialogs, the range thumb, and the light-mode Room Base.
- **Ground** (`ground`): true off-white canvas (`L = 0.978`, `#f8f8f8` light; `0.205`, `#171717` dark). Sits slightly below pure white in light mode so white cards stand out cleanly.
- **Chrome** (`chrome`): neutral shell anchor for the sticky top bar (`bg-chrome/92`), desktop sidebar, and tablet mini-rail (`L = 0.958`, `#f1f1f1` light; `0.165`, `#0e0e0e` dark).
- **Sunken** (`sunken`): recessed controls, segmented tracks, active neutral nav items, neutral chips/badges, ghost hovers, and shortcut pills (`L = 0.935`, `#e9e9e9` light; lifted `0.318`, `#323232` in dark so controls read clearly above `surface`).
- **Surface Hover / Sunken Hover** (`surface-hover`, `sunken-hover`): explicit interactive fill steps for card rows and sunken pills, avoiding ad-hoc alpha modifiers.
- **Ink Strong** (`ink-strong`): darkest neutral (`#171717` in light, dimmed off-white `#ececec` in dark) for page titles, card headings, and active nav text.
- **Ink** (`ink`): primary body copy, student names, and the "until" time on a name card (`#2a2a2a` light, `#d7d7d7` dark). Never pure `#000` or `#fff`.
- **Mute** (`mute`): secondary text (`#5b5b5b` light, `#aeaeae` dark): field labels, card reason lines, summaries, inactive nav items, table headers, "what's next" lines.
- **Faint** (`faint`): tertiary text (`#717171` light, `#979797` dark): placeholders, search/arrow icons, idle Now dot, zero counts. Verified ≥ 4.5:1 AA on both `surface` and `ground` in light and dark modes while staying clearly lighter than `mute`.
- **Line / Line Strong** (`line`, `line-strong`): neutral row/grid hairlines (`#e3e3e3` light / `#2f2f2f` dark) and ~85% white control edges (`#cfcfcf` light / `#414141` dark) for range tracks, unselected toggles, and scrollbars.
- **Scrim** (`scrim`): neutral translucent backdrop behind drawers and dialogs (`oklch(0.15 0 0 / 0.22)` light; `oklch(0 0 0 / 0.55)` dark). Never opaque.
- **Room Default** (`room-default`): neutral gray (`#8f8f8f`) fallback room and dot colour when a location or group has no colour.

### Layer 2 — Functional Brand Accent (Pine Ramp)
Built on an 11-step OKLCH Pine ramp (`--p-50`..`--p-950`, `H = 162°`) and **strictly rationed** so rarity gives it force (Linear-style restraint: never painted on passive chrome, sidebars, inactive tiles, or neutral segmented tabs):

- **Pine** (`pine`): the one shell accent (`--p-600` in light; shifted down the ramp to `--p-300` in dark). Wordmark, primary CTA buttons, live "Now" button, active module tile in the 9-dot switcher, active toggles/switches, checkboxes/radios, slider fill, focus outlines, carets, text selection (22% mix), and compact unread/active dots.
- **Pine Hover** (`pine-hover`): steps **darker** in light mode (`--p-700`, grounding interactive depth) and **lighter** in dark mode (`--p-250`).
- **Pine Link** (`pine-link`): slightly brighter Pine (`--p-550` light, `--p-300` dark) for inline links and interactive text accents (AA+ on surface & ground).
- **On Pine** (`on-pine`): text and icons on a pine fill (white in light, `--p-950` deep pine ink in dark).
- **Pine Wash / Hover / Subtle / Border** (`pine-soft`, `pine-soft-hover`, `pine-subtle`, `pine-border`): used sparingly for the `pine` badge tone, checked plan-editor options, and the board's active Group filter chip (inline at every width; on a phone the floating + only adds).
- **Live Signal** (`live`): only the dot inside the "Now" button while live; calibrated to read cleanly on `--pine` in both light and dark modes.

### Layer 3 — Semantic Status & OKLCH Chart Spectrum
Status roles break cleanly away from neutral/brand colors and share **matched OKLCH perceived lightness** (`L ≈ 0.50` text / `0.95` soft wash in light; `L ≈ 0.77–0.83` text / `0.29` wash in dark), each with a symmetric triple (`<role>`, `<role>-soft`, `<role>-border`):

- **Danger** (`danger`, `danger-soft`, `danger-border`): errors, destructive buttons, one-off & inactive badges.
- **Warn** (`warn`, `warn-soft`, `warn-border`): paused, waiting, holiday, unassigned, and pending-attention indicators.
- **Ok** (`ok`, `ok-soft`, `ok-border`): positive confirmation (warm leaf green at `H = 142°`, clearly distinct from Pine `162°`).
- **Info** (`info`, `info-soft`, `info-border`): neutral-informational banners and tags when a message is neither warning nor brand selection.
- **Data / Chart Spectrum** (`chart-1` .. `chart-8`): eight perceptually brightness-matched OKLCH data colors (locked `L = 0.56, C = 0.094` in light; `L = 0.74, C = 0.108` in dark, stepped across the hue wheel, 100% in sRGB gamut).

### Channel B — User-Defined Colours (Locations, Groups/Clubs, Attendance Marks)
Locations, groups, and Attendance roll-call marks carry a user-picked `#rrggbb` hex via `<ColorPicker>` (`components/color-picker.tsx`), which leads with 16 curated OKLCH swatches (`lib/color-swatches.ts`, 4×4 spectrum grid, 100% sRGB in-gamut) plus a custom fallback. Raw hexes are **never painted unclamped** — `app/globals.css` normalizes `--c` via OKLCH relative-colour clamping (with `color-mix` fallbacks) so even extreme custom picks (neon yellow, white, black) stay calm and pass WCAG AA in both themes:

- `.room` / `.room-quiet`: normalized tint (`11%` light / `16%` dark; `5%` / `8%` quiet) mixed into `--room-base` (`surface` in light, `ground` in dark) so name cards always stay lighter than their room.
- `.room-ink`: clamped OKLCH lightness (`0.28–0.43` light / `0.78–0.86` dark, chroma capped) for room names and headcounts (≥ 6.4:1 light, ≥ 7.1:1 dark).
- `.plan-block` / `.plan-block-meta`: Weekly-plan blocks (`14%` light / `22%` dark into `surface`) with clamped hue-derived primary and secondary text (never generic gray on colored blocks).
- `.dot` (`Dot`): 10px circle clamped to `L = 0.42–0.76` (light) / `0.60–0.80` (dark) so yellow stays genuinely sunny while light/dark extremes never vanish.
- `.mark-bar`, `.mark-pill` / `.mark-pill-on`, `.mark-tile` / `.mark-tile-on`: Attendance roll-call marks — active fills clamp to `L = 0.47` with white text in light mode and `L = 0.78` with `#121212` text in dark mode (≥ 5.75:1); inactive icons and tiles clamp mark ink and use soft washes without one-sided stripes.

### Dark mode
The user picks Light, Dark or System (the default, which follows `prefers-color-scheme`) with the icon picker in the account menu and on Settings; the choice lives in localStorage on that device. An inline script in the root layout resolves it to `data-theme="light|dark"` on `<html>` before first paint and tracks OS changes, and the dark tokens hang off `:root[data-theme="dark"]`, never a media query. Rather than mechanically inverting light mode, dark mode doubles the contrast step between background layers (4–6% OKLCH lightness steps from `chrome` → `ground` → `surface` → `sunken`), shifts the Pine accent down the ramp (`300` resting / `250` hover), dims primary ink off pure white, and lightens borders and shadow edge rings so elevated surfaces always read clearly. Rooms switch their base to Ground and the room tint rises to 18% (quiet tint 8%), so rooms read as tinted floor and name cards sit lighter on top. Never write a colour or shadow that only works in one mode: use the tokens.

### Named Rules
**The One Pine Rule.** Pine is the only accent the shell owns. One primary (pine) button per view; everything else is secondary, ghost or danger.

**The Mixed-Down Rule.** A user's location or group colour never appears as a raw fill, text colour or border. It is mixed into the Room Base (`.room`, `.room-quiet`) or Ink (`.room-ink`), or shown as a small Dot.

## Typography

**Font:** Nunito Sans (loaded with `next/font/google`, latin and latin-ext subsets for Turkish), falling back to `system-ui, sans-serif`.

**Character:** a rounded, friendly humanist sans used at bold weights for headings and plain weights for text; warm without being playful or heavy. Tabular numerals are on for the whole body, so times and counts align.

### Hierarchy
- **Display** (700, 1.75rem, line-height 1, -0.01em): the board clock only. Its weekday line below is 0.8125rem at 600 in Mute; the date itself is in the date field beside it.
- **Count** (700, 1.625rem, line-height 1): room headcounts and the location name in the single-result Answer panel, in room ink.
- **Headline** (700, 1.5rem, -0.01em): every page title (`PageHeader` and the detail-page h1s).
- **Wordmark** (700, 1.25rem, -0.01em, pine): "unitakip", lowercase, in the top bar; 1.5rem on the login page. The student name in the Answer panel uses the same 1.25rem at 700 in ink.
- **Title** (700, 1rem): Card headings, room names and group tile names.
- **Body** (400, 0.875rem): the default for inputs, lists, tables, notices and paragraphs.
- **Action** (600, 0.875rem): buttons, nav tabs, back links.
- **Name** (600, 0.84375rem): the student name on a name card.
- **Meta** (400, 0.75rem): name-card reason and footer lines, secondary counts.
- **Label** (700, 0.75rem, mute): form field labels and table headers, in sentence case.
- **Tag** (700, 0.6875rem): badges.

Weights in use: 400 for running text; 500 for the primary item in a list or table row (a location, a student name in the table); 600 for actions and supporting emphasis (buttons, nav tabs, the name and "until" time on a name card, the board's weekday line, notices, back links, bold fragments inside "next" text); 700 for headings, counts, labels, badges, the board's Group filter chip and the selection count. Nothing is heavier than 700.

### Named Rules
**The Weight Ranks Rule.** Rank by weight before size. Stay on the sizes above; if something needs more importance, step its weight up, not its size, and never past 700.

**The Two Sizes Rule.** A name card uses exactly two sizes: the name, and everything else (0.75rem).

**The Sentence Case Rule.** No uppercase, no letter-spaced (tracked) labels anywhere. The only letter-spacing in the system is the slight negative tracking on Display, Headline and Wordmark. The language code in the picker (TR, EN) is a code, not a label.

## Layout

- **Shell:** a mobile-first platform shell (`components/app-shell.tsx`). A 56px sticky top bar in Ground at 92% with a medium backdrop blur, taking the bar shadow once the page scrolls under it: on desktop (`md+`), the sidebar toggle, wordmark, and `/ Module` breadcrumb at the start; contextual search pill centred (full Surface pill with Card shadow on `/board`, compact Sunken pill on other pages); at the end, the Notification bell, a **9-dot (`Grip`) app switcher** (with a Warn dot when another Module or Admin needs attention), and the account avatar. Clicking the 9-dot switcher opens a minimal Google Workspace-style popover (`w-72`, Surface, Room radius, Lift shadow): a 3-column Module icon grid (48px rounded Pine Wash tiles, filled Pine while active, with live Warn Wash count badges) above a compact 2-column Core utility row (`Home`, `Settings`, and `Admin` with pending-users badge for admins). Down the start side on desktop runs a focused sidebar for the active Module only (no Home tab, no hairlines between rows; quiet Module heading at top, 40px rows with 20px icons, Pine Wash fill and bold Pine text while current; Settings pages show the Settings categories, General then one per Module, under a quiet Settings heading; other Core pages show Core sections). The legal links (Privacy, Terms) sit quietly at the foot of the account menu, not in the sidebar. Student accounts get the same frame without search and scoped strictly to Student Modules and sections.
- **Home**: staff Home (`/home`) is one overview page of parts the registry supplies (ADR 0016); a Student account's Home is `/me`. No Module tiles remain.
- **Search:** the top-bar search is the board's search. On the board it filters live and Enter opens the single matching student; on any other page Enter takes the query to the board. Leaving the board clears it.
- **Navigation by width:** from 1280px the focused sidebar (240px, on Ground) sits beside the content, and the menu button folds it to the mini rail and back (remembered per device). From 768px to 1280px a 76px mini rail of the active Module's sections sits beside the content, and the menu button opens the sidebar as a modal drawer over Scrim. Below 768px (`< md`) there is no sidebar or top-bar menu button: navigation moves to a **fixed floating capsule bottom dock** pinned to the viewport bottom (independently of page content length) with up to 4 tabs for the active Module (promoting an active overflow section into slot 4 automatically) plus a rightmost circular **9-dot (`Grip`) app switcher button** that slides up the minimal bottom sheet (3-column Module icon grid, any overflow module sections, Core utilities, and legal links). Search on phones folds to a top-bar icon that opens the field across the bar with a back arrow.
- **Width:** content is centred at a maximum of 90rem in the space beside the guide; the top bar spans the full window.
- **Gutters:** 16px on phones, 24px from 640px, 28px from 1024px. Content has 20px top and bottom padding.
- **Page header:** title and actions on one wrapping row, 24px below it to the content.
- **Rhythm:** 16px between major blocks (board sections, room grid, card grids); 12px inside headers and toolbars; 8px between name cards; 8px or less inside components.
- **Board, from 1024px:** always two zones. The room with the most students takes the left column (about 1.55 : 1 against the right). The right column stacks the other occupied rooms full-width, sorted by headcount (most first), 16px apart; below them the empty rooms form a quiet group with 8px gaps, as many columns as fit at 12rem each. Inside a room, cards fill a whole-cell grid of auto-filled columns at least 9.25rem wide, so cards line up across rows. An occupied room lists its students under a heading per Group present in it, 12px apart (Groups A–Z, then "No group"; Clubs don't count; a Group with nobody in the room gets no heading, and a room where nobody has a Group has no headings). The heading is 12px Mute at 700, aligned with the cards: the Group's Dot, its name, then its headcount in Faint.
- **Empty rooms:** from 1024px a compact one-line quiet room (a Dot, the name in Ink, and a Faint zero at the end) instead of a full room with a card grid. The zero says "nobody here"; no words repeat it. Below 1024px they collapse further into one wrapping line, led by "Empty" in Mute at 700: each room only its Dot and name at 600, no room tint and no zero, so a phone never scrolls past a stack of zeros.
- **Headcount:** below 1024px only, the board's status row (after the Group filter, in Mute) reads "Facility 12 · Uni 5 · elsewhere 3", then "· No Uni plan 2" only when there are any. From 1024px every room's own count is on one screen, so the row would only repeat them. No "live · updated" time: the clock already shows the live instant and the pulsing Now says it is live; a board that stopped updating gets its own notice. It counts the rooms the board arranges (`countHeads` in `modules/schedules/board-rooms.ts`): the Facility-role room, the Uni-role room (travelling students included), and every other room plus students with no location. It follows the shown time and the Group filter, never the search. Each part keeps its words together, so at phone width the row wraps between parts.
- **Changing soon:** a strip above the rooms (`app/[lang]/(staff)/(schedules)/board/changing-soon.tsx`): a `Card` without padding whose heading is a full-width 44px toggle with "Changing soon" at 700, the "N students in the next hour" count in Mute and a Mute chevron at the end. Below it, one row per group from `changingSoon()` in `modules/schedules/changing-soon.ts`: the start time at 700, a Mute `ArrowRight` (mirrored in RTL), the destination's Dot and name at 600, "· label" in Mute when it differs, then the students as locale-joined links ("Ada, Ben and Cem"). It lists students whose next block starts within 60 minutes of the shown time and on the shown day, after the Group filter and the search, and renders nothing when nobody changes. Collapsed to the heading line below 1024px and open from it, until someone toggles it; that choice is remembered per device.
- **Searching:** only rooms with a match stay on the board; empty rooms drop out.
- **Card grids elsewhere:** group lists use 1, 2 (640px) and 3 (1024px) columns with 16px gaps.
- **Narrow forms:** login and waiting pages centre one panel at max 28rem.
- **Breakpoints:** Tailwind defaults (640, 768, 1024, 1280, 1536px). No custom breakpoints.

### Phone behaviour
- Phones use a fixed floating capsule bottom dock (`Surface` at 95% with Lift shadow and backdrop blur, safe-area inset aware) with the active Module's tabs and a rightmost circular 9-dot (`Grip`) app switcher button opening the minimal Module grid bottom sheet. Search sits behind a top-bar icon that opens across the bar with a back arrow.
- The board has no search of its own; the clock and time controls lead the page and wrap on narrow screens.
- Below 1024px rooms stack in one column, in this order: occupied rooms by headcount, then the fullest room, then the empty rooms as one line of dots and names. Name cards flow at a 9.25rem minimum, which gives two columns on phones from 360px wide.
- A search that matches exactly one student shows the Answer panel: the student, where, why, until, and what's next, in that student's room tint. A secondary "Add one-off entry" ends it and opens the exception form in a Dialog, starting at the shown time rounded down to the quarter hour and ending an hour later.

### Named Rules
**The Whole House Rule.** Density must not drop: a typical house fits one desktop screen. Don't add padding, larger cards or extra lines to name cards to "breathe".

**The Logical Sides Rule.** The root sets `dir` from the locale. Use start/end utilities (`ms-`, `ps-`, `start-`, `border-s`, `text-start`) and flip directional icons with `rtl:rotate-180`; never left/right.

## Elevation & Depth

Soft and low: depth is carried by tone (tinted rooms on an off-white ground, white things on both) and by diffuse, themed shadows. Only white objects lift. Every shadow pairs a faint 1px ring, which keeps the edge visible at rest without a drawn border, with a soft spread below.

### Shadow Vocabulary
All three are `:root` variables in `app/globals.css` with separate dark values (a light ring at 6 to 9% white and deeper black spreads). Use them through the arbitrary shadow utility with the variable name, for example `shadow-[var(--shadow-card)]`; never hand-write a shadow.
- **Card** (`--shadow-card`): ring plus a 1px drop plus a 10px diffuse shadow. The resting edge of name cards, Cards, secondary buttons, inputs and selects, the range thumb, the board's Group filter chip, the no-match message and the login and waiting panels. It replaces a border.
- **Lift** (`--shadow-lift`): ring plus a wider 20px diffuse shadow. Hover on a linked name card, secondary buttons and inputs.
- **Bar** (`--shadow-bar`): a near-invisible 1px underline plus a long, soft falloff. The sticky top bar, once the page scrolls under it.
- **Room hover**: a linked room (group list tile) gains the Card shadow on hover.

### Named Rules
**The Flat Room Rule.** Rooms never carry a shadow or border at rest; their tint is their edge. Shadows belong to white objects.

**The Soft Edge Rule.** White objects, fields included, get their edge from a shadow token, not a border. Lines are for dividing rows inside a list, table or grid.

## Shapes

Soft, rounded, never sharp. Four distinct radii, nested so the outer shape is always rounder than what it holds:
- **Pill** (fully round): every button, nav tab, badge, chip, dot, the board search field, the language picker, and the range track and thumb.
- **Room** (20px): rooms, Cards, the Answer panel, login and waiting panels, the no-match message.
- **Notice** (16px): inline notices.
- **Card / Field** (12px): name cards; text inputs, selects and date inputs; bordered lists inside forms, the weekly-plan frame and plan-editor options. Linked cards stretch their link over the whole card with the same radius.

Borders are rare: hairlines divide list and table rows, frame the weekly plan and the drawer, and the plan editor's unselected day toggles carry Line Strong. Buttons, cards, panels, fields and the top bar have none. A border is never coloured; the one exception is the range thumb's 2px pine ring.

## Components

All shared pieces live in `components/ui/` (`index.tsx`: `btn`, `input`, `label`, `backLink`, `Card`, `PageHeader`, `Dot`, `Badge`, `Empty`, `Notice`; one file per control: `Button`, `Input`, `Select`, `Dialog`, ...), `components/name-card.tsx` and `components/app-nav.tsx`. Every control is a ui-sdk part styled in its `components/ui/` file (see `docs/ui-sdk.md`): a control's look is changed there, once. Reuse them; do not restyle copies.

### Buttons
Pills in the Action style (0.875rem, 600), 6px by 14px, icon gap 6px, icons fixed at 16px. Background, colour and shadow transitions only. Disabled: 50% opacity and a not-allowed cursor.
- **Primary:** Pine fill, On Pine text, Pine Hover on hover. One per view, for the main action.
- **Secondary:** Surface with the Card shadow and no border, Ink text; the Lift shadow on hover.
- **Current:** Ink Strong fill, Surface text. A selection rather than an action: the chosen tab of a few links (a student's tabs, This week / Next week) or a pressed toggle (the board's "Now" while live, a roll call's Edit), so it never takes Pine.
- **Ghost:** no fill, Mute text; Sunken fill and Ink text on hover. Shell actions (admin, sign out) and low-weight actions. **Ghost icon** is the same at 6px horizontal padding for icon-only controls (edit a row, close a dialog); give it a `title`.
- **Danger:** no fill, Danger text, Danger Wash on hover. **Danger icon** is the same at 6px horizontal padding for remove-row buttons; give it a `title`.
- **Back link:** a 600-weight Mute text link with an arrow above detail pages; Ink and underline on hover.
- **Focus:** the global 2px pine outline, 2px offset.

### Inputs / Fields
- **Style:** Surface, no border, the Card shadow as its edge, 12px radius, 6px by 12px, Body size. Hover lifts to the Lift shadow (shadow transition).
- **Focus:** a 2px pine ring at 30%; no outline.
- **Labels:** wrap the field in `label`: a column with 4px gap, 0.75rem weight 700 Mute, sentence case.
- **Search:** the same input made a pill with a leading search icon.
- **Range:** the `.range` class (in `app/globals.css`) for every slider, with `--fill` set inline to the value as a percentage. A 6px pill track in Line Strong, the part before the thumb in Pine; a 20px Surface thumb with a 2px pine ring and the Card shadow, scaling up slightly while dragged; the focus outline sits on the thumb.
- **Native controls:** checkbox and radio use Pine as accent colour. Placeholders are Faint.

### Cards / Containers
- **Card:** Surface, 20px radius, 16px padding, Card shadow. Optional header with a Title heading and actions, 12px below. Never nest a Card in a Card.
- **Room:** the `.room` class with `--c` set to the location or group colour; 14px padding on the board, 16px for group tiles. Room heading: name in room ink at Title size and the headcount at Count size pushed to the end. Use a room wherever a location or group visually groups people or plan facts (board, group list tiles, group member grid, a student's current-location strip, `NowNextStrip`, shared by the staff student page and the student's Uni plan tab).
- **Empty room:** `.room room-quiet`, one line at 10px by 16px with 8px gaps: a Dot, the name in Ink at 0.875rem 700, and the count at 1rem 700 in Faint at the end.
- **Lists inside a Card:** rows separated by Line dividers, Body size, row name at 500.

### Name Card (signature)
The student, as a place card. Use `NameCard` for every student shown as an item: board rooms, group members, anywhere else a student is listed as a card. Don't build a second student card.
- White, 12px radius, 8px by 12px, Card shadow at rest so the edge reads without hovering; the Lift shadow when its link is hovered (200ms).
- Line 1: the name (Name style), followed by tags (Badges: one-off in danger, paused in warn). The name stays whole: tags that don't fit beside it drop below it, and only a name too long for the card on its own truncates.
- Line 2 (Meta, Mute): the reason (a Dot plus group name, the uni course, or the one-off title; never the room the card already sits in); the "until" time sits tight against the end edge in Ink, weight 600.
- Line 3 (Meta, Mute): what comes next, a Dot plus time and place. When it starts the moment the current block ends, the time is left out: the "until" time above already says it.
- Everything else truncates; the card grows taller only for tags that drop below the name.

### Day preview (board)
`DayPreview` (`app/[lang]/(staff)/(schedules)/board/day-preview.tsx`) shows a board card's whole shown day without leaving the board. The card stays as dense as before; the preview carries the extra detail.
- Opens 350ms after a mouse rests on a card, or at once when keyboard focus reaches the card's link. For 400ms after one closes, the next card opens at once, so moving along a room flows. Touch never opens it: a tap on the card still opens the student.
- A 20rem Surface sheet at the 16px radius with the Lift shadow and 6px padding, placed 6px under the card on its start edge (above it when the space below is short). It settles 4px toward the card over 150ms with an exponential ease-out (no movement with reduced motion). It ignores the pointer and closes on leave, click, scroll, resize and Escape.
- Contents: "Day schedule" in Label style with the short weekday and date at the end, then one row per block from `board_week()`, filtered to the board's shown day: start time (Meta), a Dot, the label (0.8125rem) and the detail and place in Mute. Blocks are contiguous, so start times alone are complete. Past rows are Faint/Mute, upcoming rows are Ink at 600, and the current row is a small room (its block's tint, 10px radius) with its label in room ink at 700.
- The day streams in as a promise after the board renders and never delays it. While it loads, the sheet shows bones; if loading fails, it says so in one Mute line.
- **On touch** (primary pointer coarse) each card also gets a day control at the end of its name line: a 16px CalendarClock in Mute on a 44px target laid over the card's top end corner, so the card stays as dense; it is labelled "Day schedule for {name}". It opens the same day list in a `Dialog` titled with the student's name, followed by a secondary "Open student page" link; a finger swiping the sheet down from its top also closes it. A tap on the name still opens the student.

### Badges and chips
Pills, Tag style, 1px by 8px, no wrapping. Semantic tones: `neutral` (Sunken/Mute), `pine` (Pine Wash/Pine), `ok` (Ok Wash/Ok), `warn` (Warn Wash/Warn), `danger` (Danger Wash/Danger), `info` (Info Wash/Info), with backwards-compatible aliases `slate`, `blue`, `amber`, `red`.

A Duty type's short code is one chip everywhere (`DutyCode`): a pill, 2px by 6px, 0.75rem at 700, at least 2.25rem wide, Sunken with Ink Strong; Warn Wash/Warn while nobody holds the Duty, Faint and struck through once retired, solid Pine with On Pine while picked or highlighted.

The board's Group filter starts the board's status row. With nothing picked it is a Surface pill with the Card shadow, weight 700 Ink ("All students" and a Mute chevron; the select keeps "Group or Club" as its accessible name) that is the trigger of a `Select`, whose list (plain names, no dots) holds "All students", then Groups and Clubs in two labelled option groups, "Groups" and "Clubs" (an empty section is left out). One Group or Club is picked at a time. With a Group or Club picked it becomes the active Group chip: Pine Wash fill, Pine text at 700, the Group's Dot, then its name (which still opens the select) and a ✕ that clears the filter, each half taking a 10% Pine hover. It uses Pine Wash, the "selected" tone, not solid Pine, which stays with the one primary action. Keyboard focus on the trigger draws the usual 2px Pine outline at a 2px offset, and the ✕ takes the standard focus outline.

The student list's Needs attention filters sit beside its Group filter, under a "Needs attention" label (12px Mute at 700): one secondary pill per flag (`ROSTER_FLAGS` in `lib/roster.ts`), its label then its count in Mute (Faint at zero, so an empty filter still shows). The picked one takes Pine Wash with Pine text at 700, like the active Group chip, and picking it again or the ghost "Clear filter" clears it. Both filters are links kept in the URL (`?group=`, `?attention=`), and the counts follow the Group filter. A search field (the round one with a leading search icon, as on Users) comes first in that row and narrows the list by full name as you type, kept in the page only; the Name header sorts it A–Z or Z–A, its arrow in Pine. The Status column shows only when an inactive student is listed.

### Notices
`Notice`: a 16px-radius block, 12px by 16px, Body size weight 600. `danger`/`red` (Danger Wash/Danger, `role="alert"`) for errors; `warn`/`amber` (Warn Wash/Warn, `role="status"`) for page-level warnings; `ok` (Ok Wash/Ok) for positive confirmations; `info` (Info Wash/Info) for neutral guidance. `Empty` is plain Mute Body text for empty states.

### Navigation
`AppShell` (`components/app-shell.tsx`) owns the entire navigation frame, top-bar search (`useShellSearch()`), desktop 9-dot app switcher popover, focused sidebar/mini-rail, and mobile floating capsule dock + bottom sheet, built directly from the Modules' manifests (`lib/module-manifest.ts`) and streamed session counts (`ShellSessionSync`). `useAppPath()` (`components/app-nav.tsx`) resolves the locale-stripped pathname.

`LanguageSwitcher`: a ghost pill (10px by 6px, Action style, Mute, Sunken and Ink on hover) holding the Languages icon and the uppercase language code. The pill is the trigger of a `Select` whose list shows the full language names; focus shows the pine outline on the pill. In the account menu it renders as a full-width row (`variant="row"`) with the current language name on the end.

`UserMenu` (`components/user-menu.tsx`): a 36px round avatar with the user's initials (first and last name, uppercased in the UI locale), Pine Wash fill and Pine text, filled Pine while open. A click or tap toggles it (a `Popover`); Escape and outside clicks close it. The panel is a 288px Surface sheet with a 16px radius, the Lift shadow and 6px padding, settling in over 150ms from the top-right. It holds the name, email and Admin tag, personal notification settings, install prompt, language, theme, and sign-out (Danger Wash on hover). Settings and Admin live in the 9-dot app switcher.

### Submission review panel
A pending Uni plan submission is reviewed where the student lives: the first block on the staff student page, above `NowNextStrip`. A Warn Wash panel at the Room radius, 16px padding, 12px gaps, Warn text throughout:
- Heading row: the Inbox icon (20px), "Sent a new uni plan" at Title size, the sent time in Body, and a "Detailed view" link to `/submissions/[id]` at the end.
- The changes as `SubmissionDiff` (`modules/schedules/components/submission-diff.tsx`) on a white inset (Surface, 12px radius, Card shadow): Added (pine badge), Changed (warn badge, the old entry struck through in Mute), Removed (neutral badge), then how many entries stay the same.
- One Body line on what Confirm does, then `SubmissionDecision` (`modules/schedules/components/submission-decision.tsx`): Confirm as the page's primary button (the exceptions form's Add drops to secondary while a submission waits), then an optional reason and a danger Reject.
The Students list marks the student with a Warn "New plan" badge and opens with a Warn Wash line naming each waiting student as a link. The full review page reuses the same two components.

### Toast
`Toast` (`components/toast.tsx`): one transient confirmation, used where a change takes effect at once and can be taken back (the admin console's approvals and role changes, removing a student from a Roll call, removing an Exception, removing a Group or Club member). A Surface sheet at the Notice radius with the Lift shadow, Action-weight Ink text after a 16px icon (CircleCheck in Ok, or CircleAlert in Danger for errors), an optional ghost "Undo" in Pine and an icon-only dismiss. It sits centred at the bottom, rises 8px into place over 200ms (no movement with reduced motion), stays while hovered or focused and leaves after 8s otherwise. Its live region is always mounted. Prefer it to a confirm dialog when undo is possible; keep confirms for changes that can't be cleanly undone.

### Dialog
`Dialog` (`components/ui/dialog.tsx`): a modal ui-sdk Dialog for a short form over the page (the board's "Add one-off entry"). A Surface sheet with the Lift shadow over the Scrim: on phones it spans the width along the bottom edge with only its top corners at the Room radius, within thumb reach; from 640px it is centred, 32rem wide at most, fully rounded. A Title-style heading and a Ghost icon close button lead it. Escape, a tap on the Scrim and the close button close it; focus stays inside while open and returns to the control that opened it. With `swipeToClose` (the board's day sheet), a touch drag down from the top follows the finger and closes it past 80px or on a quick flick; otherwise it springs back over 200ms (at once with reduced motion).

### Loading placeholders
`components/skeleton.tsx` is every Suspense fallback. A placeholder keeps the page's real shape so nothing jumps when data lands: white things stay white with the Card shadow, rooms stay tinted (in Room Default), name cards keep their exact box, and only the text becomes bones.
- **Bone** (`.bone`): a pill of translucent Ink (7% light, 8% dark), so it sits correctly on Ground, Surface and any room tint. Sized to the text it replaces: about the cap height of that line, at varied fixed widths.
- **Shimmer:** one soft band of light (`--bone-glint`) fixed to the viewport, so it crosses the whole page at once rather than each bone flickering on its own. It sweeps every 2.2s and rests off-screen for the last third of each cycle. With reduced motion there is no sweep, only a slow opacity breathe.
- **Delay:** the placeholder fades in after 120ms, so a fast load never flashes it.
- **Layouts:** `BoardSkeleton` (controls, status line, the fullest room and the others), `ListSkeleton` (a Card of rows), `TilesSkeleton` (group tiles), `DetailSkeleton` (header, a room strip, the week). Each announces the loading message once as a `role="status"` and hides its shapes from assistive tech.
- Never show a bare "Loading…" line for page content, and never use a spinner for a whole page.

### Dot
A 10px circle in a location or group's raw colour (Room Default when unset). Decorative (`aria-hidden`); the name next to it carries the meaning.

## Do's and Don'ts

### Do:
- **Do** use the tokens (`bg-ground`, `bg-surface`, `text-mute`, `border-line` and the rest, defined in `app/globals.css`) for every colour, so dark mode works for free.
- **Do** give white objects their edge with `--shadow-card` (and `--shadow-lift` on hover), so the edge is soft and themed.
- **Do** show students with `NameCard` and group people by location or group with `.room` and `--c` (plus `.room-quiet` for an empty room). Mix tints into `--room-base`, never straight into Surface.
- **Do** keep one primary (pine) button per view.
- **Do** stay on the type sizes and radii above, and rank by weight, at most 700.
- **Do** keep density: whole-cell card grids, 8px card gaps, truncation instead of wrapping on cards.
- **Do** use lucide-react icons only, at 16px in controls (14px inline in text), `aria-hidden` when a label is present.
- **Do** put every string in `locales/<code>/messages.json` and every date, time and number through the i18n formatters; write and test with Turkish first, since its strings run longer.
- **Do** use start/end (logical) properties and flip directional icons in RTL.

### Don't:
- **Don't** add playful ornament: no illustrations, emoji, confetti, decorative gradients or mascots.
- **Don't** use coloured side or top borders (stripes) on cards, rows or notices. A location's colour shows as a room tint or a Dot.
- **Don't** use uppercase or letter-spaced labels, kickers or eyebrows above headings.
- **Don't** paint a user's location colour raw as a fill, text colour or border.
- **Don't** put shadows or borders on rooms, or nest a Card inside a Card.
- **Don't** draw borders around buttons, cards, panels or the top bar, or hand-write a shadow value; use the shadow tokens.
- **Don't** use extrabold (800) or black weights.
- **Don't** reintroduce Tailwind palette colours (`slate-*`, `gray-*`, `blue-*` and so on), `bg-white` or `text-white`; they skip dark mode and the world.
- **Don't** use any other icon set, or text glyphs as icons.
- **Don't** hard-code user-facing text or date formats in components.

## Open items

- Reviewed on the board from user-supplied captures (light/dark, desktop/phone); other pages not yet captured.
- A kiosk or wall-display variant is an idea for later; it should reuse rooms at a larger scale.
