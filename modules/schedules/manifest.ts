// Schedules' manifest (ADR 0004): client-safe, read through the Module registry. The guide finds
// Schedules by these prefixes and lists these sections for each shell; the sections marked
// `shortcut` are also the shortcuts on its tile on Home.
import { createElement } from "react";
import { CalendarClock, CalendarDays, CalendarRange, GraduationCap, Layers, LayoutDashboard, Shapes, Users } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";

export const manifest = {
  id: "schedules",
  name: "nav.schedules",
  icon: createElement(CalendarRange),
  prefixes: ["/board", "/students", "/groups", "/clubs", "/exceptions", "/locations", "/submissions", "/me/week"],
  sections: {
    staff: [
      { href: "/board", label: "nav.board", icon: createElement(LayoutDashboard), shortcut: true },
      // Everyone's running and upcoming Exceptions, for a shift handover.
      { href: "/exceptions", label: "nav.exceptions", icon: createElement(CalendarClock), shortcut: true },
      // Uni plan submissions are reviewed on each student's page, so Students carries their count
      // (a guide extra). The full list of submissions lives behind Settings.
      { href: "/students", label: "nav.students", icon: createElement(Users), list: { fold: 7, long: true }, shortcut: true },
      { href: "/groups", label: "nav.groups", icon: createElement(Layers), list: { fold: 5 } },
      { href: "/clubs", label: "nav.clubs", icon: createElement(Shapes), list: { fold: 5 } },
    ],
    // Student accounts: My week, and their own Uni plan.
    student: [
      { href: "/me/week", label: "nav.myWeek", icon: createElement(CalendarDays), shortcut: true },
      { href: "/me/week/uni-plan", label: "nav.uniPlan", icon: createElement(GraduationCap), shortcut: true },
    ],
  },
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
