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
import * as groups from "@/lib/groups";
import * as students from "@/lib/students";
import * as users from "@/lib/users";
import { administrationCategories, guideCounts, manifests, shellLanding } from "@/modules/registry";

/** Where the wordmark goes: Staff Home. */
const LANDING = shellLanding("staff");

/** Where a search from another page lands: the Live board, which filters its rooms by the query. */
const SEARCH_HREF = "/board";

/**
 * The staff shell: on a computer one fixed sidebar (ADR 0016) with every area, and Administration,
 * the bell and the account menu at its bottom; on phones five fixed tabs in a floating bar. The (staff) route
 * group's layout, and the staff side of the (roll-calls) one.
 */
export function StaffShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      shell="staff"
      landing={LANDING}
      searchHref={SEARCH_HREF}
      modules={manifests}
      roster={roster}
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
  const [counts, pendingUsers, unread, welcome, active, allGroups] = await Promise.all([
    guideCounts(supabase, i18n),
    isAdmin ? users.countPending(supabase) : 0,
    unreadCount(supabase),
    onboarding.needsOnboarding(supabase),
    students.active(supabase, { groupId: null }),
    groups.getGroups(supabase),
  ]);
  // What the search palette finds besides pages.
  const searchable = active.map((s) => ({
    id: s.id,
    publicId: s.publicId,
    name: i18n.t("common.fullName", { first: s.firstName, last: s.lastName }),
  }));
  const searchableGroups = allGroups.map((g) => ({ publicId: g.publicId, name: g.name, kind: g.kind }));
  return { staff, isAdmin, pendingUsers, unread, counts, welcome, searchable, searchableGroups };
});

async function StaffSessionBridge() {
  const { counts, isAdmin, pendingUsers, unread, searchable, searchableGroups } = await loadSession();
  return (
    <ShellSessionSync
      counts={counts}
      isAdmin={isAdmin}
      pendingUsers={pendingUsers}
      unread={unread}
      students={searchable}
      groups={searchableGroups}
      administration={administrationCategories(isAdmin)}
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
        administration
        vapidPublicKey={getVapidPublicKey()}
      />
    </>
  );
}

/** The notification bell, at the bottom of the sidebar (in Home's header on phones). */
async function SessionNotificationBell() {
  const { unread } = await loadSession();
  return <NotificationBell href="/inbox" initialCount={unread} />;
}
