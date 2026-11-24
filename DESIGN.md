---
name: unitakip
description: Staff app showing where every student is, laid out as a seating plan of tinted rooms and white name cards.
colors:
  pine: "#355a4b"
  pine-hover: "#426b5a"
  on-pine: "#ffffff"
  pine-soft: "#e5eee9"
  live: "#6fd99d"
  ground: "#f4f5f2"
  surface: "#ffffff"
  sunken: "#eff1ed"
  ink: "#2b312d"
  mute: "#646c66"
  faint: "#6b726c"
  line: "#ebede8"
  line-strong: "#dde1da"
  scrim: "rgb(19 23 20 / 0.18)"
  room-default: "#94a3a0"
  danger: "#b3332a"
  danger-soft: "#fbe8e5"
  warn: "#7a5600"
  warn-soft: "#fbefcf"
  ok: "#2f7a4f"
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

A quiet sage-tinted neutral field with a single deep pine accent, kept low in contrast: ink is a soft charcoal rather than near-black, and the lines are barely there. All other hue comes from user-defined location and group colours, always mixed down.

### Primary
- **Pine** (`pine`): the one shell accent. The current nav tab, the primary button, the live "Now" button, the wordmark, the focus outline and input focus ring, the caret, text selection (22% mix), the filled part and thumb ring of the `.range` slider, and the native accent of checkboxes and radios.
- **Pine Hover** (`pine-hover`): hover state of anything filled pine.
- **On Pine** (`on-pine`): text and icons on a pine fill.
- **Pine Wash** (`pine-soft`): pale pine for the "pine" badge tone, the sticky bulk-selection bar, its one-off entry panel (Room radius, 16px padding) and selected rows on the student table, checked options in the plan editor, and the board's active Group chip.
- **Live Signal** (`live`): only the dot inside the "Now" button while the board is live; it pulses while the board is current and holds still once a live board has gone stale. Bright in light mode; a deep green in dark mode, so the dot still shows on the light-sage pine fill.

### Neutral
- **Ground** (`ground`): the page background behind everything (set on `html` and `body`).
- **Surface** (`surface`): white in light mode, a lifted green-grey in dark. Name cards, Cards, inputs, secondary buttons, the range thumb, the top bar (at 90% with a medium backdrop blur), the plan editor drawer. In light mode it is also the Room Base that room tints mix into.
- **Sunken** (`sunken`): hover fill for ghost buttons, nav tabs and plan-editor options, the neutral badge tone, and hover on weekly-plan slots.
- **Ink** (`ink`): primary text, the "until" time on a name card. A soft charcoal; never pure black.
- **Mute** (`mute`): secondary text: field labels, card reason lines, summaries, inactive nav tabs, table headers, the "what's next" footer line on a name card, the "nobody here" line of an empty room, the language picker at rest.
- **Faint** (`faint`): tertiary text: placeholders, search and arrow icons, the idle Now dot, the zero count of an empty room. AA on white in light mode, but still for hints only, never for content a user must read to act.
- **Line** (`line`): the few remaining hairlines: list and table dividers, the drawer edge and its header and footer, the weekly-plan grid and frame, section dividers inside a Card.
- **Line Strong** (`line-strong`): the unfilled range track, the unselected day toggles in the plan editor, scrollbar thumbs.
- **Scrim** (`scrim`): the translucent backdrop behind the plan editor drawer (pine-black at 18%; black at 45% in dark). It only dims: the weekly plan must stay readable behind the drawer so staff can see the slot they are editing. Never use an opaque fill here.
- **Room Default** (`room-default`): the fallback room and dot colour when a location or group has no colour.

### Status
- **Danger / Danger Wash** (`danger`, `danger-soft`): errors (Notice red), the danger buttons' text and hover fill, the "one-off" badge.
- **Warn / Warn Wash** (`warn`, `warn-soft`): paused and waiting states (Notice amber, "paused" badge, the pending-users count on the admin pill, the pending-submissions count on the Students guide row, the review panel and the "new plan" badge and list notice for a pending submission, the holiday-mode badge, the board's not-live and stale notices).
- **Ok** (`ok`): success text. Defined as a token; use it for positive confirmation only.

### Location colour (data, not tokens)
Locations and groups carry a user-picked hex. It is never painted raw. It enters the UI four ways:
- `.room`: background = that colour mixed into the Room Base (`--room-base`) at the room tint (`--room-tint`: 12% light, 18% dark). Room Base is Surface in light mode and Ground in dark mode, so a white or lifted name card always stays lighter than its room.
- `.room-quiet` (added to `.room`): the same mix at the quiet tint (`--room-tint-quiet`: 5% light, 8% dark), for empty rooms only.
- `.room-ink`: text = that colour mixed 68% with Ink, for room names and headcounts.
- `Dot`: a 10px solid circle of the raw colour, next to group names, reason lines, "next" lines and empty-room names.
- Weekly-plan blocks: background mixed 16% into Surface, text mixed 62% with Ink.

### Dark mode
The user picks Light, Dark or System (the default, which follows `prefers-color-scheme`) with the icon picker in the account menu and on Settings; the choice lives in localStorage on that device. An inline script in the root layout resolves it to `data-theme="light|dark"` on `<html>` before first paint and tracks OS changes, and the dark tokens hang off `:root[data-theme="dark"]`, never a media query. Every neutral and status token has a dark value in `app/globals.css` (ground becomes a near-black green, Surface a lifted green-grey above it, pine becomes a light sage so it still reads as the accent, On Pine becomes dark, Live becomes a deep green), and so does every shadow token. Rooms switch their base to Ground and the room tint rises to 18% (quiet tint 8%), so rooms read as tinted floor and name cards sit lighter on top. Never write a colour or shadow that only works in one mode: use the tokens.

### Named Rules
**The One Pine Rule.** Pine is the only accent the shell owns. One primary (pine) button per view; everything else is secondary, ghost or danger.

**The Mixed-Down Rule.** A user's location or group colour never appears as a raw fill, text colour or border. It is mixed into the Room Base (`.room`, `.room-quiet`) or Ink (`.room-ink`), or shown as a small Dot.

## Typography

**Font:** Nunito Sans (loaded with `next/font/google`, latin and latin-ext subsets for Turkish), falling back to `system-ui, sans-serif`.

**Character:** a rounded, friendly humanist sans used at bold weights for headings and plain weights for text; warm without being playful or heavy. Tabular numerals are on for the whole body, so times and counts align.

### Hierarchy
- **Display** (700, 1.75rem, line-height 1, -0.01em): the board clock only. Its date line below is 0.8125rem at 600 in Mute.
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

Weights in use: 400 for running text; 500 for the primary item in a list or table row (a location, a season, a student name in the table, an author in history); 600 for actions and supporting emphasis (buttons, nav tabs, the name and "until" time on a name card, the board's date line, notices, back links, bold fragments inside "next" text); 700 for headings, counts, labels, badges, the season chip and the selection count. Nothing is heavier than 700.

### Named Rules
**The Weight Ranks Rule.** Rank by weight before size. Stay on the sizes above; if something needs more importance, step its weight up, not its size, and never past 700.

**The Two Sizes Rule.** A name card uses exactly two sizes: the name, and everything else (0.75rem).

**The Sentence Case Rule.** No uppercase, no letter-spaced (tracked) labels anywhere. The only letter-spacing in the system is the slight negative tracking on Display, Headline and Wordmark. The language code in the picker (TR, EN) is a code, not a label.

## Layout

- **Shell:** laid out like a video site (`components/app-shell.tsx`). A 56px sticky top bar in Ground at 90% with a medium backdrop blur, which takes the bar shadow only once the page scrolls under it: the menu button and wordmark at the start, the search pill centred (max 40rem: a Surface field with the card shadow and an attached Sunken search button, a pine ring on focus), then at the end, for admins, an Admin pill (Sunken, shield icon and label, icon only below 640px, the pending-users count as a Warn Wash pill, Pine Wash while current) just before the account avatar. Down the start side runs the guide, built from the Modules' manifests through the Module registry (`modules/registry.ts`): Home first, then inside a Module its daily sections (Schedules: Live board, One-off entries, Students with the pending Uni plan submissions as a Warn Wash count, Groups, Clubs), or on a Core page (History, Settings, Admin) one row per Module with its name and icon, linking to its first section. Home links to the viewer's Home (`/home` for staff, `/me` for Student accounts). Each row sits in its own block between Line hairlines (12px above and below), and the legal links sit at the guide's foot. Students and Groups keep their icon row and list their members under it, like a video site's subscriptions: active students under a heading per Group (Groups A–Z, then "No group"; Groups with no active students are left out, and there are no headings when no student has a Group; the heading is 12px Mute at 700, aligned with the names), each Group's students A–Z by display name, each a 24px Line Strong circle with initials (10px, 700) and a 6px Warn dot when a Uni plan submission waits; groups by name, each a 24px circle in the group's room tint with its initial in room ink. The mark sits in the icon column (10px start inset, 14px gap) so names align with the section labels. Students fold after 7 (one fold across their headings) and groups after 5 behind a "Show more" row (chevron in the icon column) that toggles to "Show fewer"; a current member always shows, takes the Pine Wash highlight (its avatar turns Surface with Pine letters) and the section row gives it up. While the members load, each section holds its folded rows as bones (a 24px circle and a name-length bone per row, plus the Show more row for Students), so nothing below shifts when they arrive. Submissions have no guide row: they are reviewed on the student's page, and the full list (`/submissions`) is reached from a card on Settings. Guide rows are 40px, a 20px icon and Action text; the current row is a Pine Wash fill with Pine text at 700 and a heavier icon stroke. The account menu holds identity, then History and Settings (staff), then install, language, theme and sign-out. Locations is a full-width section at the end of the Settings page (`/locations` redirects to `/settings#locations`). Student accounts get the same frame without search, with Home and, inside Schedules, their two sections (My week, Uni plan); on their Home the guide shows Home and one row per Module.
- **Home** (`app/[lang]/home-tiles.tsx`, staff at `/home`, Student accounts at `/me`): the page title, then one tile per Module in registry order (one column, two from 768px, three from 1280px). A tile is a Surface panel at the Room radius with the Card shadow and 16px padding, 12px gaps: the Module's 20px Pine icon and name (Title), the summary line (Body at 600; with the attention tone a Warn Wash block at a 12px radius, 6px by 12px, Warn text), then its shortcuts as secondary buttons at least 44px tall, so they work one-handed on a phone. While the summary loads it is a bone; a summary that fails leaves the tile without the line, and a Module with no summary for the viewer has no tile.
- **Search:** the top-bar search is the board's search. On the board it filters live and Enter opens the single matching student; on any other page Enter takes the query to the board. Leaving the board clears it.
- **Guide by width:** from 1280px the full guide (240px, on Ground) sits beside the content, and the menu button folds it to the mini rail and back (remembered per device). From 768px to 1280px an 80px mini rail of the daily sections (20px icon in a 48 by 32px pill over a 0.6875rem label; the current one in a Pine Wash pill) sits beside the content, and the menu button opens the full guide as a drawer: Surface, lift shadow, over the Scrim, modal (Escape, scrim tap or any navigation closes it). Below 768px there is no rail; the menu button opens the drawer, and search folds to an icon that opens the field across the whole bar with a back arrow.
- **Width:** content is centred at a maximum of 90rem in the space beside the guide; the top bar spans the full window.
- **Gutters:** 16px on phones, 24px from 640px, 28px from 1024px. Content has 20px top and bottom padding.
- **Page header:** title and actions on one wrapping row, 24px below it to the content.
- **Rhythm:** 16px between major blocks (board sections, room grid, card grids); 12px inside headers and toolbars; 8px between name cards; 8px or less inside components.
- **Board, from 1024px:** always two zones. The room with the most students takes the left column (about 1.55 : 1 against the right). The right column stacks the other occupied rooms full-width, sorted by headcount (most first), 16px apart; below them the empty rooms form a quiet group with 8px gaps, as many columns as fit at 12rem each. Inside a room, cards fill a whole-cell grid of auto-filled columns at least 9.25rem wide, so cards line up across rows. An occupied room lists its students under a heading per Group present in it, 12px apart (Groups A–Z, then "No group"; Clubs don't count; a Group with nobody in the room gets no heading, and a room where nobody has a Group has no headings). The heading is 12px Mute at 700, aligned with the cards: the Group's Dot, its name, then its headcount in Faint.
- **Empty rooms:** a compact one-line quiet room (a Dot, the name in Ink, a Mute "nobody here" only when the row is at least 17rem wide, and a Faint zero at the end) instead of a full room with a card grid.
- **Headcount:** the board's status row (after the season chip and the Group filter, in Mute) reads "Facility 12 · Uni 5 · elsewhere 3", then "· No Uni plan 2" only when there are any, then the live "updated" time. It counts the rooms the board arranges (`countHeads` in `modules/schedules/board-rooms.ts`): the Facility-role room, the Uni-role room (travelling students included), and every other room plus students with no location. It follows the shown time and the Group filter, never the search. Each part keeps its words together, so at phone width the row wraps between parts.
- **Changing soon:** a strip above the rooms (`app/[lang]/(staff)/(schedules)/board/changing-soon.tsx`): a `Card` without padding whose heading is a full-width 44px toggle with "Changing soon" at 700, the "N students in the next hour" count in Mute and a Mute chevron at the end. Below it, one row per group from `changingSoon()` in `modules/schedules/changing-soon.ts`: the start time at 700, a Mute `ArrowRight` (mirrored in RTL), the destination's Dot and name at 600, "· label" in Mute when it differs, then the students as locale-joined links ("Ada, Ben and Cem"). It lists students whose next block starts within 60 minutes of the shown time and on the shown day, after the Group filter and the search, and renders nothing when nobody changes. Collapsed to the heading line below 1024px and open from it, until someone toggles it; that choice is remembered per device.
- **Searching:** only rooms with a match stay on the board; empty rooms drop out.
- **Card grids elsewhere:** group lists use 1, 2 (640px) and 3 (1024px) columns with 16px gaps.
- **Narrow forms:** login and waiting pages centre one panel at max 28rem.
- **Breakpoints:** Tailwind defaults (640, 768, 1024, 1280, 1536px). No custom breakpoints.

### Phone behaviour
- Phones get no bottom tab bar: the sections live in the drawer behind the menu button, and search behind the search icon (see Guide by width).
- The board has no search of its own; the clock and time controls lead the page and wrap on narrow screens.
- Below 1024px rooms stack in one column, in this order: occupied rooms by headcount, then the fullest room, then empty rooms (as many 12rem columns as fit). Name cards flow at a 9.25rem minimum, which gives two columns on phones from 360px wide.
- A search that matches exactly one student shows the Answer panel: the student, where, why, until, and what's next, in that student's room tint. A secondary "Add one-off entry" ends it and opens the exception form in a Dialog, starting at the shown time rounded down to the quarter hour and ending an hour later.

### Named Rules
**The Whole House Rule.** Density must not drop: a typical house fits one desktop screen. Don't add padding, larger cards or extra lines to name cards to "breathe".

**The Logical Sides Rule.** The root sets `dir` from the locale. Use start/end utilities (`ms-`, `ps-`, `start-`, `border-s`, `text-start`) and flip directional icons with `rtl:rotate-180`; never left/right.

## Elevation & Depth

Soft and low: depth is carried by tone (tinted rooms on an off-white ground, white things on both) and by diffuse, themed shadows. Only white objects lift. Every shadow pairs a faint 1px ring, which keeps the edge visible at rest without a drawn border, with a soft spread below.

### Shadow Vocabulary
All three are `:root` variables in `app/globals.css` with separate dark values (a light ring at 6 to 9% white and deeper black spreads). Use them through the arbitrary shadow utility with the variable name, for example `shadow-[var(--shadow-card)]`; never hand-write a shadow.
- **Card** (`--shadow-card`): ring plus a 1px drop plus a 10px diffuse shadow. The resting edge of name cards, Cards, secondary buttons, inputs and selects, the range thumb, the season chip, the no-match message and the login and waiting panels. It replaces a border.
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

All shared pieces live in `components/ui.tsx` (`btn`, `input`, `label`, `backLink`, `Card`, `PageHeader`, `Dot`, `Badge`, `Empty`, `Notice`), `components/name-card.tsx` and `components/app-nav.tsx`. Reuse them; do not restyle copies.

### Buttons
Pills in the Action style (0.875rem, 600), 6px by 14px, icon gap 6px, icons fixed at 16px. Background, colour and shadow transitions only. Disabled: 50% opacity and a not-allowed cursor.
- **Primary:** Pine fill, On Pine text, Pine Hover on hover. One per view, for the main action. The board's "Now" button is primary while live, secondary otherwise.
- **Secondary:** Surface with the Card shadow and no border, Ink text; the Lift shadow on hover.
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
- **Empty room:** `.room room-quiet`, one line at 10px by 16px with 8px gaps: a Dot, the name in Ink at 0.875rem 700, "nobody here" in Meta Mute, and the count at 1rem 700 in Faint at the end.
- **Lists inside a Card:** rows separated by Line dividers, Body size, row name at 500.

### Name Card (signature)
The student, as a place card. Use `NameCard` for every student shown as an item: board rooms, group members, anywhere else a student is listed as a card. Don't build a second student card.
- White, 12px radius, 8px by 12px, Card shadow at rest so the edge reads without hovering; the Lift shadow when its link is hovered (200ms).
- Line 1: the name (Name style, truncates), followed by tags (Badges: one-off in danger, paused in warn).
- Line 2 (Meta, Mute): the reason (a Dot plus group name, uni plan or one-off title); the "until" time sits tight against the end edge in Ink, weight 600.
- Line 3 (Meta, Mute): what comes next, a Dot plus time and place.
- Everything truncates; the card never grows taller to fit long text.

### Day preview (board)
`DayPreview` (`app/[lang]/(staff)/(schedules)/board/day-preview.tsx`) shows a board card's whole shown day without leaving the board. The card stays as dense as before; the preview carries the extra detail.
- Opens 350ms after a mouse rests on a card, or at once when keyboard focus reaches the card's link. For 400ms after one closes, the next card opens at once, so moving along a room flows. Touch never opens it: a tap on the card still opens the student.
- A 20rem Surface sheet at the 16px radius with the Lift shadow and 6px padding, placed 6px under the card on its start edge (above it when the space below is short). It settles 4px toward the card over 150ms with an exponential ease-out (no movement with reduced motion). It ignores the pointer and closes on leave, click, scroll, resize and Escape.
- Contents: "Day schedule" in Label style with the short weekday and date at the end, then one row per block from `board_week()`, filtered to the board's shown day: start time (Meta), a Dot, the label (0.8125rem) and the detail and place in Mute. Blocks are contiguous, so start times alone are complete. Past rows are Faint/Mute, upcoming rows are Ink at 600, and the current row is a small room (its block's tint, 10px radius) with its label in room ink at 700.
- The day streams in as a promise after the board renders and never delays it. While it loads, the sheet shows bones; if loading fails, it says so in one Mute line.
- **On touch** (primary pointer coarse) each card also gets a day control at the end of its name line: a 16px CalendarClock in Mute on a 44px target laid over the card's top end corner, so the card stays as dense; it is labelled "Day schedule for {name}". It opens the same day list in a `Dialog` titled with the student's name, followed by a secondary "Open student page" link; a finger swiping the sheet down from its top also closes it. A tap on the name still opens the student.

### Badges and chips
Pills, Tag style, 1px by 8px, no wrapping. Tones (prop names kept from the earlier look): `slate` = Sunken/Mute (neutral), `blue` = Pine Wash/Pine, `amber` = Warn Wash/Warn (paused, waiting, holiday), `red` = Danger Wash/Danger (one-off). The board's season chip is a Surface pill with the Card shadow, weight 700 Ink.

The board's Group filter sits beside the season chip. With nothing picked it looks like the season chip ("Group or Club: All students" and a Mute chevron) with an invisible native select over it, so the options are the platform's own list (plain names, no dots): "All students", then Groups and Clubs in two labelled option groups, "Groups" and "Clubs" (an empty section is left out). One Group or Club is picked at a time. With a Group or Club picked it becomes the active Group chip: Pine Wash fill, Pine text at 700, the Group's Dot, then its name (which still opens the select) and a ✕ that clears the filter, each half taking a 10% Pine hover. It uses Pine Wash, the "selected" tone, not solid Pine, which stays with the one primary action. Keyboard focus on the hidden select draws the usual 2px Pine outline at a 2px offset around the half it covers, and the ✕ takes the standard focus outline.

The student list's Needs attention filters sit beside its Group filter, under a "Needs attention" label (12px Mute at 700): one secondary pill per flag (`modules/schedules/needs-attention.ts`), its label then its count in Mute (Faint at zero, so an empty filter still shows). The picked one takes Pine Wash with Pine text at 700, like the active Group chip, and picking it again or the ghost "Clear filter" clears it. Both filters are links kept in the URL (`?group=`, `?attention=`), and the counts follow the Group filter.

### Notices
`Notice`: a 16px-radius block, 12px by 16px, Body size weight 600. Red (Danger Wash/Danger, `role="alert"`) for errors; amber (Warn Wash/Warn, `role="status"`) for warnings that belong to the page rather than a single field. `Empty` is plain Mute Body text for empty states.

### Navigation
`GuideNav` / `MiniGuideNav` (`components/app-nav.tsx`): the guide's rows and the mini rail, as described under Layout. Both take every Module's manifest from the shell layout and find the current Module from the path (`lib/module-manifest.ts`); they take the session's counts (and the guide the member lists), keyed by Module, and render without a current row as the prerendered fallback (`live={false}`), since reading the path can suspend. `AppShell` (`components/app-shell.tsx`) owns the frame, the drawer and the top-bar search (`useShellSearch()`).

`LanguageSwitcher`: a ghost pill (10px by 6px, Action style, Mute, Sunken and Ink on hover) holding the Languages icon and the uppercase language code. A native select is laid invisibly over it, so the open menu lists full language names; focus shows the pine outline on the pill. In the account menu it renders as a full-width row (`variant="row"`) with the current language name on the end.

`UserMenu` (`components/user-menu.tsx`): a 36px round avatar with the user's initials (first and last name, uppercased in the UI locale), Pine Wash fill and Pine text, filled Pine while open; for admins a 12px Warn dot with a Surface ring marks pending users. Hover opens it (180ms leave delay); click or tap toggles; Escape and outside clicks close it. The panel is a 288px Surface sheet with a 16px radius, the Lift shadow and 6px padding, settling in over 150ms from the top-right. It holds the name and email, an Admin tag for admins, a hairline, the secondary sections as 10px-radius rows (16px Mute icon, Action style, Sunken hover, the current one in Pine Wash and Pine), Admin with its pending count, a hairline, then language and sign-out (Danger Wash on hover).

### Submission review panel
A pending Uni plan submission is reviewed where the student lives: the first block on the staff student page, above `NowNextStrip`. A Warn Wash panel at the Room radius, 16px padding, 12px gaps, Warn text throughout:
- Heading row: the Inbox icon (20px), "Sent a new uni plan" at Title size, the sent time in Body, and a "Detailed view" link to `/submissions/[id]` at the end.
- The changes as `SubmissionDiff` (`modules/schedules/components/submission-diff.tsx`) on a white inset (Surface, 12px radius, Card shadow): Added (pine badge), Changed (warn badge, the old entry struck through in Mute), Removed (neutral badge), then how many entries stay the same.
- One Body line on what Confirm does, then `SubmissionDecision` (`modules/schedules/components/submission-decision.tsx`): Confirm as the page's primary button (the exceptions form's Add drops to secondary while a submission waits), then an optional reason and a danger Reject.
The Students list marks the student with a Warn "New plan" badge and opens with a Warn Wash line naming each waiting student as a link. The full review page reuses the same two components.

### Toast
`Toast` (`components/toast.tsx`): one transient confirmation, used where a change takes effect at once and can be taken back (the admin console's approvals and role changes). A Surface sheet at the Notice radius with the Lift shadow, Action-weight Ink text after a 16px icon (CircleCheck in Ok, or CircleAlert in Danger for errors), an optional ghost "Undo" in Pine and an icon-only dismiss. It sits centred at the bottom, rises 8px into place over 200ms (no movement with reduced motion), stays while hovered or focused and leaves after 8s otherwise. Its live region is always mounted. Prefer it to a confirm dialog when undo is possible; keep confirms for changes that can't be cleanly undone.

### Dialog
`Dialog` (`components/dialog.tsx`): a native modal `<dialog>` for a short form over the page (the board's "Add one-off entry"). A Surface sheet with the Lift shadow over the Scrim: on phones it spans the width along the bottom edge with only its top corners at the Room radius, within thumb reach; from 640px it is centred, 32rem wide at most, fully rounded. A Title-style heading and a Ghost icon close button lead it. Escape, a tap on the Scrim and the close button close it; focus stays inside while open and returns to the control that opened it. With `swipeToClose` (the board's day sheet), a touch drag down from the top follows the finger and closes it past 80px or on a quick flick; otherwise it springs back over 200ms (at once with reduced motion).

### Loading placeholders
`components/skeleton.tsx` is every Suspense fallback. A placeholder keeps the page's real shape so nothing jumps when data lands: white things stay white with the Card shadow, rooms stay tinted (in Room Default), name cards keep their exact box, and only the text becomes bones.
- **Bone** (`.bone`): a pill of translucent Ink (7% light, 8% dark), so it sits correctly on Ground, Surface and any room tint. Sized to the text it replaces: about the cap height of that line, at varied fixed widths.
- **Shimmer:** one soft band of light (`--bone-glint`) fixed to the viewport, so it crosses the whole page at once rather than each bone flickering on its own. It sweeps every 2.2s and rests off-screen for the last third of each cycle. With reduced motion there is no sweep, only a slow opacity breathe.
- **Delay:** the placeholder fades in after 120ms, so a fast load never flashes it.
- **Layouts:** `BoardSkeleton` (controls, season line, the fullest room and the others), `ListSkeleton` (a Card of rows), `TilesSkeleton` (group tiles), `DetailSkeleton` (header, a room strip, the week). Each announces the loading message once as a `role="status"` and hides its shapes from assistive tech.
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
