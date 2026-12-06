"use client";

import {
  CalendarCheck as CalendarCheckIcon,
  ChartColumn as ChartColumnIcon,
  ClipboardCheck as ClipboardCheckIcon,
  ListChecks as ListChecksIcon,
  type LucideProps,
} from "lucide-react";

// Attendance's guide icons, behind a client boundary: the manifest's icon elements pass from the
// server to the client guide as client references. Each is a component defined here, not a
// re-export from lucide-react: a client reference to a re-export can come back undefined in a
// tab that outlived a dev server restart (docs/module-conventions.md).
export const CalendarCheck = (props: LucideProps) => <CalendarCheckIcon {...props} />;
export const ChartColumn = (props: LucideProps) => <ChartColumnIcon {...props} />;
export const ClipboardCheck = (props: LucideProps) => <ClipboardCheckIcon {...props} />;
export const ListChecks = (props: LucideProps) => <ListChecksIcon {...props} />;
