// Attendance's manifest (ADR 0004): client-safe, read through the Module registry. It owns
// /attendance and /me/attendance. In the Student account's shell every Student account gets My
// attendance (ADR 0012); Roll call takers (ADR 0008) also get Roll calls.
import { createElement } from "react";
import { CalendarCheck, ChartColumn, ClipboardCheck, ListChecks } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";

export const manifest = {
  id: "attendance",
  name: "attendance.name",
  icon: createElement(ClipboardCheck),
  areaLabel: "attendance.nav.rollCalls",
  prefixes: ["/attendance", "/me/attendance"],
  sections: {
    // The Report lives under Roll calls; the guide makes the longest matching row current.
    staff: [
      { href: "/attendance", label: "attendance.nav.rollCalls", icon: createElement(ListChecks), shortcut: true },
      { href: "/attendance/report", label: "attendance.nav.report", icon: createElement(ChartColumn), shortcut: true },
    ],
    student: [
      // After Duties in the drawer (ADR 0012), though Attendance comes before Duties in Module order.
      { href: "/me/attendance", label: "attendance.nav.myAttendance", icon: createElement(CalendarCheck), drawerOrder: 1 },
      {
        href: "/attendance",
        label: "attendance.nav.rollCalls",
        icon: createElement(ListChecks),
        shortcut: true,
        grant: "rollCallTaker",
      },
    ],
  },
} satisfies ModuleManifest;
