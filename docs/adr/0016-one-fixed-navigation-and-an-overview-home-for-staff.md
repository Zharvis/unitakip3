# One fixed Navigation for every page, and an overview Home for staff too

After weeks in production, navigation that changed with the Module you were in (a per-Module
sidebar and phone bar, reached through a 9-dot app switcher) felt disorienting, most of all on
phones, where the app is mostly used. So the **Navigation** no longer depends on where you are: on
a computer, one sidebar lists every area as a heading with all its pages under it, always visible, with search at the top and
Administration, the bell and the account menu at the bottom (the top bar goes); on a phone, a
floating tab bar of five fixed, icon-only items, the last one the account menu, one set for Staff
and one for Student accounts. Pages without an icon are reached from other pages (Home, tabs at the
top of an area, links on Roster pages, search), not from a "more" menu. Users never need to know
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

## Consequences

- Modules contribute Home parts for staff through the registry, as they already do for students
  (ADR 0003, ADR 0011); the Core still never imports a Module.
- Onboarding's tour is rewritten for the new Navigation; already onboarded Users don't see it again.
