// Duties' manifest (ADR 0004): client-safe, read through the Module registry.
// Staff active plan ships in #136; Archive (#137) and Student My duties (#138) join later.
import { createElement } from "react";
import { ClipboardList } from "./icons";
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
    ],
    student: [],
  },
} satisfies ModuleManifest;
