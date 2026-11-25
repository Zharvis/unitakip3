// Duties' manifest (ADR 0004): client-safe, read through the Module registry. Guide sections stay
// empty until the Staff and Student Duties pages ship in #136–#138 so no dead links appear.
import { createElement } from "react";
import { ClipboardList } from "./icons";
import type { ModuleManifest } from "@/lib/module-manifest";

export const manifest = {
  id: "duties",
  name: "duties.name",
  icon: createElement(ClipboardList),
  prefixes: ["/duties", "/me/duties"],
  sections: {
    staff: [],
    student: [],
  },
} satisfies ModuleManifest;
