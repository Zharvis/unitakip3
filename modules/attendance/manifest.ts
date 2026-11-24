// Attendance's manifest (ADR 0004): client-safe, read through the Module registry. Attendance is
// for staff only: it owns /attendance and has no sections in the Student account's shell, so a
// Student account's guide never lists it.
import { createElement } from "react";
import { ChartColumn, ClipboardCheck, ListChecks } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";

export const manifest = {
  id: "attendance",
  name: "attendance.name",
  icon: createElement(ClipboardCheck),
  prefixes: ["/attendance"],
  sections: {
    // Roll calls is exact: the Report lives under it and is current on its own.
    staff: [
      { href: "/attendance", label: "attendance.nav.rollCalls", icon: createElement(ListChecks), exact: true, shortcut: true },
      { href: "/attendance/report", label: "attendance.nav.report", icon: createElement(ChartColumn), shortcut: true },
    ],
    student: [],
  },
} satisfies ModuleManifest;
