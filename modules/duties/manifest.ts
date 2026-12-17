// Duties' manifest (ADR 0004): client-safe, read through the Module registry.
// Staff active plan (#136), Archive (#137), and Student My duties (#138) are registered here.
import { createElement } from "react";
import { Archive, CalendarClock, ClipboardList, PencilLine } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";
import { DUTY_TYPES_HREF } from "./links";

/** Notification kind ids, declared here and imported by `notifications.ts` (one source). */
export const DUTIES_UPDATED = "duties_updated";
export const DUTIES_CLEARED = "duties_cleared";

export const manifest = {
  id: "duties",
  name: "duties.name",
  icon: createElement(ClipboardList),
  areaLabel: "duties.name",
  prefixes: ["/duties", "/me/duties"],
  sections: {
    staff: [
      {
        href: "/duties",
        label: "duties.nav.active",
        icon: createElement(ClipboardList),
      },
      // The plan being prepared: the page where staff draft the next one.
      { href: "/duties/draft", label: "duties.nav.draft", icon: createElement(PencilLine) },
      // Rounds that publish themselves later (ADR 0018).
      { href: "/duties/planned", label: "duties.nav.planned", icon: createElement(CalendarClock) },
      {
        href: "/duties/archive",
        label: "duties.nav.archive",
        icon: createElement(Archive),
      },
    ],
    student: [
      {
        href: "/me/duties",
        label: "duties.nav.myDuties",
        icon: createElement(ClipboardList),
      },
    ],
  },
  searchPages: [
    // The active plan page is also found as "Duty plan"; the duty types are set in Administration.
    { href: "/duties", label: "duties.nav.dutyPlan" },
    { href: DUTY_TYPES_HREF, label: "duties.settings.types" },
  ],
  notifications: [
    {
      id: DUTIES_UPDATED,
      shell: "student",
      label: "duties.notifications.updated.label",
      description: "duties.notifications.updated.description",
      pushEnabled: true,
      pushTitle: "duties.notifications.updated.pushTitle",
      pushBody: "duties.notifications.updated.pushBody",
    },
    {
      id: DUTIES_CLEARED,
      shell: "student",
      label: "duties.notifications.cleared.label",
      description: "duties.notifications.cleared.description",
      pushEnabled: true,
      pushTitle: "duties.notifications.cleared.pushTitle",
      pushBody: "duties.notifications.cleared.pushBody",
    },
  ],
} satisfies ModuleManifest;
