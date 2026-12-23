import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { SystemShell } from "../system-shell";
import { ViewerShell } from "../viewer-shell";

/**
 * Settings, every User's own page (`/settings`): one page in the viewer's own shell (System,
 * staff, Student account or Guest). The layout only picks the shell; the page checks access itself.
 */
export default function SettingsLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <Suspense fallback={<div className="flex-1" />}>
      <OwnShell>{children}</OwnShell>
    </Suspense>
  );
}

async function OwnShell({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  if (user.role === "system_admin") return <SystemShell>{children}</SystemShell>;
  return <ViewerShell role={user.role}>{children}</ViewerShell>;
}
