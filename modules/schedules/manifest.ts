// Schedules' manifest (ADR 0004): client-safe, read through the Module registry. The guide finds
// Schedules by these prefixes and lists these sections for each shell. Students, Groups and Clubs are the
// Roster's (ADR 0011, lib/roster.ts): Schedules' plan editors live under those URLs, in its route
// group, and the guide shows them as part of the Roster.
import { createElement } from "react";
import { CalendarClock, CalendarDays, CalendarRange, GraduationCap, LayoutDashboard } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";
import { HOLIDAYS_HREF, LOCATIONS_HREF } from "./links";

export const manifest = {
  id: "schedules",
  name: "nav.schedules",
  icon: createElement(CalendarRange),
  // The area is named after its main page, the Live board, not after the Module.
  areaLabel: "nav.board",
  prefixes: ["/board", "/exceptions", "/submissions", "/me/week"],
  sections: {
    staff: [
      { href: "/board", label: "nav.board", icon: createElement(LayoutDashboard) },
      // Everyone's running and upcoming Exceptions, for a shift handover.
      { href: "/exceptions", label: "nav.exceptions", icon: createElement(CalendarClock) },
      // The waiting Uni plan submissions and every active student's Uni plan status; carries the
      // count of waiting submissions (a guide count).
      { href: "/submissions", label: "nav.uniPlans", icon: createElement(GraduationCap) },
    ],
    // Student accounts: My week, and their own Uni plan.
    student: [
      { href: "/me/week", label: "nav.myWeek", icon: createElement(CalendarDays) },
      { href: "/me/week/uni-plan", label: "nav.uniPlan", icon: createElement(GraduationCap), nested: true },
    ],
  },
  // Places in Administration -> Schedules.
  searchPages: [
    { href: HOLIDAYS_HREF, label: "settings.holidays" },
    { href: LOCATIONS_HREF, label: "nav.locations" },
  ],
  notifications: [
    {
      id: "uni_plan_submission_waiting",
      shell: "staff",
      label: "schedules.notifications.uniPlanWaiting.label",
      description: "schedules.notifications.uniPlanWaiting.description",
      pushEnabled: true,
      pushTitle: "schedules.notifications.uniPlanWaiting.pushTitle",
      pushBody: "schedules.notifications.uniPlanWaiting.pushBody",
    },
    {
      id: "uni_plan_submission_confirmed",
      shell: "student",
      label: "schedules.notifications.uniPlanConfirmed.label",
      description: "schedules.notifications.uniPlanConfirmed.description",
      pushEnabled: true,
      pushTitle: "schedules.notifications.uniPlanConfirmed.pushTitle",
      pushBody: "schedules.notifications.uniPlanConfirmed.pushBody",
    },
    {
      id: "uni_plan_submission_rejected",
      shell: "student",
      label: "schedules.notifications.uniPlanRejected.label",
      description: "schedules.notifications.uniPlanRejected.description",
      pushEnabled: true,
      pushTitle: "schedules.notifications.uniPlanRejected.pushTitle",
      pushBody: "schedules.notifications.uniPlanRejected.pushBody",
    },
  ],
} satisfies ModuleManifest;
