import { Suspense } from "react";
import { hasAppAccess } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { StaffShell } from "../staff-shell";
import { StudentShell } from "../student-shell";

/**
 * The Attendance pages Roll call takers share with staff (ADR 0008): the Roll calls list, a Roll
 * call, starting one. One page each, in the viewer's own shell: staff get the staff shell, everyone
 * else their Student account's. The layout only picks the shell; each page checks access itself
 * (requireRollCallAccess). Attendance's staff-only pages (the Report, a student's history) stay in
 * (staff).
 */
export default function RollCallsLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <ViewerShell>{children}</ViewerShell>
    </Suspense>
  );
}

async function ViewerShell({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  return hasAppAccess(user.role) ? <StaffShell>{children}</StaffShell> : <StudentShell>{children}</StudentShell>;
}
