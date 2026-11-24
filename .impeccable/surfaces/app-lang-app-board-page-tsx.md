---
version: 1
slug: "app-lang-app-board-page-tsx"
primary_target: "app/[lang]/(staff)/(schedules)/board/page.tsx"
related_targets: []
---

# Live board (Canlı pano)

Scope: the overview route, and through it the app-wide visual language. Mode: Operate.
Audience and job: duty teachers on a phone in a corridor ("where is X now?") and staff at a desk ("who is where overall"), equally. Light-first; dark is a secondary variant. Must not feel playful or machine-like/systematic; density must not drop below the old board.

## Direction contract

THESIS: The house as a seating plan. Each location is a softly tinted room, each student a small white name card set inside it. Refuses the category-default grid of bordered white cards with a 4px colour top-strip and the ops/departure-board look the user rejected.

OWN-WORLD: Cool off-white ground (#F5F6F3), white surfaces, pine green (#2E4A3F) as the one shell accent (active tab, primary button, slider), ink #1F2421, muted sage-grey text. Rooms are 9% tints of the user's location colour with 16px radius; names of rooms and counts in a darkened version of that colour. Name cards: white, 9px radius, hairline + soft 1px lift. Pills for tabs, chips and tags. Nunito Sans throughout, two sizes per card, rank by weight.

STORY: Staff see the whole house at once, find a name in one glance or one search, read why the student is there and where they go next, and trust it.

FIRST VIEWPORT: White top bar (wordmark, pill tabs, admin pill, user). One calm line: big time + day, Şimdi pill, date, slider, search. A season chip and count. Below, rooms sized by headcount: Facility largest, then the others; on desktop every card of a ~50-student house fits one screen. Phone: rooms stack, cards in two columns, a search hit narrows to the student's card.

FORM: Yer kartları (place cards), candidate 5 of my ordered list (re-roll round 1). seed:61bea59da076567a. Signature move: students as name cards placed in tinted rooms; the card carries name, reason/until, and a dot+time for what's next. Raises: times tight to the card edge; room size follows headcount; whole-cell card grid; one NameCard component reused across board, student lists, group members; two type sizes per card.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- Kiosk/wall display variant (feature idea) should reuse rooms at larger scale.
