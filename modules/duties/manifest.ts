// Duties' manifest (ADR 0004): client-safe, read through the Module registry.
// Staff active plan (#136) and Archive (#137) ship here; Student My duties (#138) joins later.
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
    student: [],
  },
} satisfies ModuleManifest;
