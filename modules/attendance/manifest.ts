// Attendance's manifest (ADR 0004): client-safe, read through the Module registry. It owns
// /attendance. In the Student account's shell it shows only to Roll call takers (ADR 0008), with
// Roll calls alone: a plain Student account's guide never lists it.
import { createElement } from "react";
import { ChartColumn, ClipboardCheck, ListChecks } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";

export const manifest = {
  id: "attendance",
  name: "attendance.name",
  icon: createElement(ClipboardCheck),
  prefixes: ["/attendance"],
  sections: {
    // The Report lives under Roll calls; the guide makes the longest matching row current.
    staff: [
      { href: "/attendance", label: "attendance.nav.rollCalls", icon: createElement(ListChecks), shortcut: true },
      { href: "/attendance/report", label: "attendance.nav.report", icon: createElement(ChartColumn), shortcut: true },
    ],
    student: [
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
