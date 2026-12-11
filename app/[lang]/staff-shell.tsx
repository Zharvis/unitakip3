import { Suspense, cache } from "react";
import { requireStaff } from "@/lib/auth";
import { AppShell, ShellSessionSync } from "@/components/app-shell";
import { NotificationBell } from "@/components/notification-bell";
import { UserMenu } from "@/components/user-menu";
import { PushLocaleSync } from "@/components/push-locale-sync";
import { OnboardingDialog } from "@/components/onboarding-dialog";
import { SiteFooter } from "@/components/site-footer";
import { getI18n } from "@/lib/i18n/server";
import { getVapidPublicKey, unreadCount } from "@/lib/notifications-server";
import { roster } from "@/lib/roster";
import * as onboarding from "@/lib/onboarding";
import * as students from "@/lib/students";
import * as users from "@/lib/users";
import { guideCounts, manifests, settingsCategories, shellLanding } from "@/modules/registry";

/** Staff Home, reachable from the 9-dot app switcher. */
const HOME = "/home";

/** Where the wordmark goes: the Live board, where staff open the app. */
const LANDING = shellLanding("staff") ?? HOME;

/**
 * The staff shell: top bar with search, bell, 9-dot app switcher and account avatar; focused
 * current-module sidebar on desktop and floating capsule bottom dock on phones. The (staff) route
 * group's layout, and the staff side of the (roll-calls) one.
 */
export function StaffShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      shell="staff"
      landing={LANDING}
      searchHref={LANDING}
      modules={manifests}
      roster={roster}
      settings={settingsCategories}
      sessionBridge={
        <Suspense fallback={null}>
          <StaffSessionBridge />
        </Suspense>
      }
      bell={
        <Suspense fallback={<NotificationBell href="/inbox" initialCount={0} live={false} />}>
          <SessionNotificationBell />
        </Suspense>
      }
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <SessionMenu />
        </Suspense>
      }
      footer={<SiteFooter variant="guide" />}
    >
      {children}
    </AppShell>
  );
}

/** The signed-in staff member and the counts the shell shows; loaded once per request. */
const loadSession = cache(async () => {
  const [{ supabase, staff }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const isAdmin = staff.role === "admin";
  const [counts, pendingUsers, unread, welcome, active] = await Promise.all([
    guideCounts(supabase, i18n),
    isAdmin ? users.countPending(supabase) : 0,
    unreadCount(supabase),
    onboarding.needsOnboarding(supabase),
    students.active(supabase, { groupId: null }),
  ]);
  // What the top-bar search suggests.
  const searchable = active.map((s) => ({
    id: s.id,
    publicId: s.publicId,
    name: i18n.t("common.fullName", { first: s.firstName, last: s.lastName }),
  }));
  return { staff, isAdmin, pendingUsers, unread, counts, welcome, searchable };
});

async function StaffSessionBridge() {
  const { counts, isAdmin, pendingUsers, unread, searchable } = await loadSession();
  return (
    <ShellSessionSync
      counts={counts}
      isAdmin={isAdmin}
      pendingUsers={pendingUsers}
      unread={unread}
      students={searchable}
    />
  );
}

async function SessionMenu() {
  const { staff, isAdmin, welcome } = await loadSession();
  return (
    <>
      <PushLocaleSync />
      {welcome && <OnboardingDialog shell="staff" name={staff.fullName} />}
      <UserMenu
        name={staff.fullName}
        email={staff.email}
        isAdmin={isAdmin}
        settings
        vapidPublicKey={getVapidPublicKey()}
      />
    </>
  );
}

/** Notification bell in the top bar, just before the 9-dot app switcher and account avatar. */
async function SessionNotificationBell() {
  const { unread } = await loadSession();
  return <NotificationBell href="/inbox" initialCount={unread} />;
}
