// Schedules' manifest (ADR 0004): client-safe, read through the Module registry. The guide finds
// Schedules by these prefixes and lists these sections for each shell.
import { createElement } from "react";
import { CalendarClock, CalendarDays, CalendarRange, GraduationCap, Layers, LayoutDashboard, Shapes, Users } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";

export const manifest = {
  id: "schedules",
  name: "nav.schedules",
  icon: createElement(CalendarRange),
  prefixes: ["/board", "/students", "/groups", "/clubs", "/exceptions", "/locations", "/submissions", "/my-week"],
  sections: {
    staff: [
      { href: "/board", label: "nav.board", icon: createElement(LayoutDashboard) },
      // Everyone's running and upcoming Exceptions, for a shift handover.
      { href: "/exceptions", label: "nav.exceptions", icon: createElement(CalendarClock) },
      // Uni plan submissions are reviewed on each student's page, so Students carries their count
      // (a guide extra). The full list of submissions lives behind Settings.
      { href: "/students", label: "nav.students", icon: createElement(Users), list: { fold: 7, long: true } },
      { href: "/groups", label: "nav.groups", icon: createElement(Layers), list: { fold: 5 } },
      { href: "/clubs", label: "nav.clubs", icon: createElement(Shapes), list: { fold: 5 } },
    ],
    // Student accounts: My week, and their own Uni plan.
    student: [
      { href: "/my-week", label: "nav.myWeek", icon: createElement(CalendarDays), exact: true },
      { href: "/my-week/uni-plan", label: "nav.uniPlan", icon: createElement(GraduationCap) },
    ],
  },
} satisfies ModuleManifest;
