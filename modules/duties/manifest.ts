// Duties' manifest (ADR 0004): client-safe, read through the Module registry.
// Staff active plan (#136), Archive (#137), and Student My duties (#138) are registered here.
import { createElement } from "react";
import { Archive, ClipboardList } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";

export const manifest = {
  id: "duties",
  name: "duties.name",
  icon: createElement(ClipboardList),
  prefixes: ["/duties", "/me/duties"],
  sections: {
    staff: [
      {
        href: "/duties",
        label: "duties.nav.active",
        icon: createElement(ClipboardList),
        shortcut: true,
      },
      {
        href: "/duties/archive",
        label: "duties.nav.archive",
        icon: createElement(Archive),
        shortcut: true,
      },
    ],
    student: [
      {
        href: "/me/duties",
        label: "duties.nav.myDuties",
        icon: createElement(ClipboardList),
        shortcut: true,
      },
    ],
  },
  notifications: [
    {
      id: "duties_updated",
      shell: "student",
      label: "duties.notifications.updated.label",
      description: "duties.notifications.updated.description",
      pushEnabled: true,
      pushTitle: "duties.notifications.updated.pushTitle",
      pushBody: "duties.notifications.updated.pushBody",
    },
    {
      id: "duties_cleared",
      shell: "student",
      label: "duties.notifications.cleared.label",
      description: "duties.notifications.cleared.description",
      pushEnabled: true,
      pushTitle: "duties.notifications.cleared.pushTitle",
      pushBody: "duties.notifications.cleared.pushBody",
    },
  ],
} satisfies ModuleManifest;
