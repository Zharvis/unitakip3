import { Suspense, cache } from "react";
import { requireStaff } from "@/lib/auth";
import { AppShell, ShellSessionSync } from "@/components/app-shell";
import { NotificationBell } from "@/components/notification-bell";
import { UserMenu } from "@/components/user-menu";
import { PushLocaleSync } from "@/components/push-locale-sync";
import { SiteFooter } from "@/components/site-footer";
import { getI18n } from "@/lib/i18n/server";
import { unreadCount } from "@/lib/notifications-server";
import { guideCounts, manifests, settingsCategories, shellLanding } from "@/modules/registry";

/** Staff Home, reachable from the 9-dot app switcher. */
const HOME = "/home";

/** Where the wordmark goes: the Live board, where staff open the app. */
const LANDING = shellLanding("staff") ?? HOME;

/**
 * The staff shell: top bar with search, bell, 9-dot app switcher and account avatar; focused
 * current-module sidebar on desktop and floating capsule bottom dock on phones.
 */
export default async function StaffLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <AppShell
      shell="staff"
      landing={LANDING}
      searchHref={LANDING}
      modules={manifests}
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
  const [counts, { count: pendingUsers }, unread] = await Promise.all([
    guideCounts(supabase, i18n),
    isAdmin
      ? supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "pending")
      : { count: null },
    unreadCount(supabase),
  ]);
  return { staff, isAdmin, pendingUsers: pendingUsers ?? 0, unread, counts };
});

async function StaffSessionBridge() {
  const { counts, isAdmin, pendingUsers, unread } = await loadSession();
  return <ShellSessionSync counts={counts} isAdmin={isAdmin} pendingUsers={pendingUsers} unread={unread} />;
}

async function SessionMenu() {
  const { staff, isAdmin } = await loadSession();
  return (
    <>
      <PushLocaleSync />
      <UserMenu
        name={staff.fullName}
        email={staff.email}
        isAdmin={isAdmin}
        notificationsHref="/inbox/settings"
      />
    </>
  );
}

/** Notification bell in the top bar, just before the 9-dot app switcher and account avatar. */
async function SessionNotificationBell() {
  const { unread } = await loadSession();
  return <NotificationBell href="/inbox" initialCount={unread} />;
}
