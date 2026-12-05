"use client";

import {
  CalendarClock as CalendarClockIcon,
  CalendarDays as CalendarDaysIcon,
  CalendarRange as CalendarRangeIcon,
  GraduationCap as GraduationCapIcon,
  LayoutDashboard as LayoutDashboardIcon,
  type LucideProps,
} from "lucide-react";

// Schedules' guide icons, behind a client boundary: the manifest's icon elements pass from the
// server to the client guide as client references. Each is a component defined here, not a
// re-export from lucide-react: a client reference to a re-export can come back undefined in a
// tab that outlived a dev server restart (docs/module-conventions.md).
export const CalendarClock = (props: LucideProps) => <CalendarClockIcon {...props} />;
export const CalendarDays = (props: LucideProps) => <CalendarDaysIcon {...props} />;
export const CalendarRange = (props: LucideProps) => <CalendarRangeIcon {...props} />;
export const GraduationCap = (props: LucideProps) => <GraduationCapIcon {...props} />;
export const LayoutDashboard = (props: LucideProps) => <LayoutDashboardIcon {...props} />;
