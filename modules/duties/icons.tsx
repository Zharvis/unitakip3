"use client";

import {
  Archive as ArchiveIcon,
  CalendarClock as CalendarClockIcon,
  ClipboardList as ClipboardListIcon,
  PencilLine as PencilLineIcon,
  type LucideProps,
} from "lucide-react";

// Duties' guide icons, behind a client boundary: the manifest's icon elements pass from the
// server to the client guide as client references. Each is a component defined here, not a
// re-export from lucide-react: a client reference to a re-export can come back undefined in a
// tab that outlived a dev server restart (docs/module-conventions.md).
export const ClipboardList = (props: LucideProps) => <ClipboardListIcon {...props} />;
export const Archive = (props: LucideProps) => <ArchiveIcon {...props} />;
export const PencilLine = (props: LucideProps) => <PencilLineIcon {...props} />;
export const CalendarClock = (props: LucideProps) => <CalendarClockIcon {...props} />;
