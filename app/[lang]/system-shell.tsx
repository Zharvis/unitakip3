import { Suspense } from "react";
import { requireSystemAdmin } from "@/lib/auth";
import { UserMenu } from "@/components/user-menu";
import { SystemShellFrame } from "@/components/system-shell-frame";

/**
 * The platform-only System console shell (`/system` and `/settings` for `system_admin`):
 * Facilities, System admins, personal Settings, and the Account menu.
 */
export function SystemShell({ children }: { children: React.ReactNode }) {
  return (
    <SystemShellFrame
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <SystemMenu />
        </Suspense>
      }
    >
      {children}
    </SystemShellFrame>
  );
}

async function SystemMenu() {
  const { user } = await requireSystemAdmin();
  return <UserMenu name={user.fullName} email={user.email} isSystemAdmin />;
}
