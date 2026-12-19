# Students take the Duties tab on phones

Amends ADR 0016's Navigation, replacing its amendment "Duties takes the Students tab". Looking up a
Student in a corridor is one of the two jobs staff do on a phone (PRODUCT.md), yet Students sat
three taps deep (account menu, Administration, Students). So the staff tab bar is now Home, Live
board, Roll calls, **Students** and the account menu. The Students tab is the Roster's: it goes to
the Students list, is named after it rather than after the Roster, and stays current on every
Roster page (a Student, Group or Club, and their plan editors). The sidebar and the mini rail on a
computer do not change, and a Student account's tab bar does not change.

Duties gives up its tab because it is the slot staff need least on the move. A Duty plan is a
standing plan that changes once a Cycle, drafted at a desk and often published by itself as a
Scheduled plan (ADR 0018); it is printed to hang on the wall; and Home already shows the active Duty
plan in brief and lists its gaps in the needs-attention row, each linking to the Duties pages. Home,
the Live board and Roll calls stay: Home is where staff open the app and the only tab with the
unread dot, and the Live board and Roll calls are the corridor jobs themselves.

## Considered options

- **Duties keeps its tab and Students replaces the Live board.** Rejected: "where should this
  student be right now?" is the board's job, and staff answer it for a room or a Group, not only one
  name.
- **Replace Home.** Rejected: Home is the landing page, carries the unread dot and the
  needs-attention row, and is the way back to every page without a tab.
- **A sixth tab.** Rejected: ADR 0016 fixed the bar at five icons, and a bar that grows whenever an
  area wants a tab drifts toward the "More" drawer it rejected.

## Consequences

- On a phone, staff reach Duties from Home's Duty plan part and its needs-attention items, and
  through search; the Duties tab's dot for gaps moves to Home's needs-attention row.
- Administration's row keeps its links to Students, Groups and Clubs, so Groups and Clubs, which
  still have no tab, stay one row away; they are also reached from links on a Student's page and
  through search.
