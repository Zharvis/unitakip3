# One fixed Navigation for every page, and an overview Home for staff too

After weeks in production, navigation that changed with the Module you were in (a per-Module
sidebar and phone bar, reached through a 9-dot app switcher) felt disorienting, most of all on
phones, where the app is mostly used. So the **Navigation** no longer depends on where you are: on
a computer, one sidebar lists every area as a heading with all its pages under it, always visible, with search at the top and
Administration, the bell and the account menu at the bottom (the top bar goes); on a phone, a
floating tab bar of five fixed, icon-only items, the last one the account menu, one set for Staff
and one for Student accounts. Pages without an icon are reached from other pages (Home, summary cards on an area's pages, links
on Roster pages, search), not from a "more" menu. Users never need to know
what a Module is.

Staff Home follows ADR 0012 and becomes one overview page instead of tiles per Module, and staff
open the app there instead of on the Live board. Facility configuration leaves **Settings**, which
becomes every User's own, and joins the admin console and History in **Administration**.

## Considered options

- **Keep per-Module navigation, fix the switcher.** Rejected: the changing bar was the complaint,
  and the switcher hid the sidebar's value.
- **A "More" tab on the phone for everything without an icon.** Rejected: it becomes a junk drawer
  and reintroduces knowing where things live; reaching things from where they relate is the
  pattern our users know from Instagram and YouTube.
- **Keep staff tiles beside the overview.** Rejected: nobody used them; the sidebar now does their
  job.

## Amendment: summary cards and page actions instead of a row of pills

A row of pill tabs at the top of an area's pages (Groups, Clubs, Exceptions, Uni plans, Report,
Draft, Archive) was the first way to reach pages without a tab on a phone. Users rejected it as
defeating the purpose of five fixed tabs, so staff have no such row any more. Instead:

- **Summary cards.** A page shows a card for each other page of its area it should lead to, in the
  style of Home's parts (`SummaryCard`): a heading, an arrow link and a small live preview. Live board: Exceptions (the next 24 hours) and Uni plans (the waiting count);
  Roll calls (staff only): the Attendance rates and trend, which link to the Report; Duties: the last
  archived rounds. They show at every width, and the Module that owns the page renders its own cards,
  so the Core still imports no Module. (Students first showed Groups and Clubs cards; they were
  removed as repeating the Navigation, which already lists both pages.)
- **Page actions.** On a phone a floating button above the tab bar holds what the page lets you do:
  the one action itself, or a + that fans several out as a speed dial, the main one nearest. Pages
  register them while mounted (`usePageAction`); a page's duplicated buttons hide below `md`, its
  filters sit behind a "Filter" action in a dialog, and from `md` up nothing changes. A Student
  account's My week keeps its tab row, which holds the nested Uni plan.

Rejected: shelves of round "stories" and woven sentences of links above the page (prototyped, and
less readable than cards that already match Home).

## Consequences

- Modules contribute Home parts for staff through the registry, as they already do for students
  (ADR 0003, ADR 0011); the Core still never imports a Module.
- A page that offers actions mounts one client component (or a `PageActions` list from a Server
  Component); the shell, not the page, owns the button. Adding a card or an action needs no change
  in the Core.
- Onboarding's tour is rewritten for the new Navigation; already onboarded Users don't see it again.

## Amendment: Duties takes the Students tab; the Roster is reached through Administration

> Superseded by ADR 0019: Students took the Duties tab back, and the staff tab bar is Home, Live
> board, Roll calls, Students and the account menu.

Staff on phones reach Duties daily but had no tab for it, while Students, Groups and Clubs are
opened less often and are also found through search. So the staff tab bar is Home, Live board,
Roll calls, Duties and the account menu, each tab named for its area. Administration's row of
categories (open to every staff member) ends with links to Students, Groups and Clubs, so on a phone
the Roster is reached from the account menu through Administration. These links are not
Administration categories: search already lists the Roster's pages, and they keep their own place
in the sidebar.
