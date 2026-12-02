import { Suspense } from "react";
import { requireRollCallAccess } from "@/lib/auth";
import { StaffShell } from "../staff-shell";
import { StudentShell } from "../student-shell";

/**
 * The Attendance pages Roll call takers share with staff (ADR 0008): the Roll calls list, a Roll
 * call, starting one. One page each, in the viewer's own shell: staff get the staff shell, a Roll
 * call taker their Student account's. Who the viewer is decides the shell, so it renders once
 * access is checked; anyone else leaves like from a shell that isn't theirs. Each page still checks
 * access itself. Attendance's staff-only pages (the Report, a student's history) stay in (staff).
 */
export default function RollCallsLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <ViewerShell>{children}</ViewerShell>
    </Suspense>
  );
}

async function ViewerShell({ children }: { children: React.ReactNode }) {
  const { isStaff } = await requireRollCallAccess();
  return isStaff ? <StaffShell>{children}</StaffShell> : <StudentShell>{children}</StudentShell>;
}
