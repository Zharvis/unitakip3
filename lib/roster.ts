// The Roster (ADR 0011): Students, Groups and Clubs as a Core area of the staff app. It describes
// itself to the shell the way a Module's manifest does, but it is Core: not an entry in the Module
// registry, so it has no Settings section, History or Notifications of a Module. Its tile on Home
// gets its summary from lib/roster-summary.ts.
import { createElement } from "react";
import { BookUser, Layers, Shapes, Users } from "@/components/roster-icons";
import type { RosterArea } from "@/lib/module-manifest";

export const roster = {
  id: "roster",
  name: "nav.roster",
  icon: createElement(BookUser),
  // Everything at or below these is shown as the Roster, including the plan editors
  // (/students/[id]/plan, /groups/[id]/plan, /clubs/[id]/plan), which are Schedules' pages.
  prefixes: ["/students", "/groups", "/clubs"],
  sections: {
    staff: [
      { href: "/students", label: "nav.students", icon: createElement(Users), shortcut: true },
      { href: "/groups", label: "nav.groups", icon: createElement(Layers), shortcut: true },
      { href: "/clubs", label: "nav.clubs", icon: createElement(Shapes) },
    ],
    // Student accounts have no Roster.
    student: [],
  },
} satisfies RosterArea;
