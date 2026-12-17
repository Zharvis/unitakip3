import { Suspense } from "react";
import { hasAppAccess } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { StaffShell } from "../staff-shell";
import { StudentShell } from "../student-shell";
import { SystemShell } from "../system-shell";

/**
 * Settings, every User's own page (`/settings`): one page in the viewer's own shell (System,
 * staff, or Student account). The layout only picks the shell; the page checks access itself.
 */
export default function SettingsLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <ViewerShell>{children}</ViewerShell>
    </Suspense>
  );
}

async function ViewerShell({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  if (user.role === "system_admin") return <SystemShell>{children}</SystemShell>;
  return hasAppAccess(user.role) ? <StaffShell>{children}</StaffShell> : <StudentShell>{children}</StudentShell>;
}
