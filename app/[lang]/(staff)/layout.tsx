import { Suspense, cache } from "react";
import { requireStaff } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { AdminLink, GuideNav, MiniGuideNav } from "@/components/app-nav";
import { NotificationBell } from "@/components/notification-bell";
import { UserMenu } from "@/components/user-menu";
import { PushLocaleSync } from "@/components/push-locale-sync";
import { SiteFooter } from "@/components/site-footer";
import { getI18n } from "@/lib/i18n/server";
import { unreadCount } from "@/lib/notifications-server";
import { guideCounts, guideLists, manifests, shellLanding } from "@/modules/registry";

/** Staff Home, in the guide. */
const HOME = "/home";

/** Where the wordmark goes: the Live board, where staff open the app. */
const LANDING = shellLanding("staff") ?? HOME;

/**
 * The staff shell: top bar with search and account, the guide (full, mini rail or drawer by width).
 * The guide is built from every Module's manifest through the registry; the frame prerenders, and
 * the session, each Module's counts and member lists and the current section stream into it.
 */
export default async function StaffLayout({ children }: LayoutProps<"/[lang]">) {
  const guide = { shell: "staff", home: HOME, modules: manifests } as const;
  return (
    <AppShell
      landing={LANDING}
      search
      guide={
        <Suspense fallback={<GuideNav {...guide} live={false} />}>
          <SessionGuide />
        </Suspense>
      }
      mini={
        <Suspense fallback={<MiniGuideNav {...guide} live={false} />}>
          <SessionMiniGuide />
        </Suspense>
      }
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <SessionMenu />
        </Suspense>
      }
      actions={
        <>
          <Suspense fallback={<NotificationBell href="/inbox" initialCount={0} live={false} />}>
            <SessionNotificationBell />
          </Suspense>
          <Suspense fallback={null}>
            <SessionAdminLink />
          </Suspense>
        </>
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

async function SessionGuide() {
  const [{ supabase }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const [{ counts }, lists] = await Promise.all([loadSession(), guideLists(supabase, i18n)]);
  return <GuideNav shell="staff" home={HOME} modules={manifests} counts={counts} lists={lists} />;
}

async function SessionMiniGuide() {
  const { counts } = await loadSession();
  return <MiniGuideNav shell="staff" home={HOME} modules={manifests} counts={counts} />;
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
        sections
        notificationsHref="/inbox/settings"
      />
    </>
  );
}

/** Notification bell in the top bar, just before Admin and the account avatar. */
async function SessionNotificationBell() {
  const { unread } = await loadSession();
  return <NotificationBell href="/inbox" initialCount={unread} />;
}

/** Admin in the top bar, for admins, with the sign-ins waiting for approval. */
async function SessionAdminLink() {
  const { isAdmin, pendingUsers } = await loadSession();
  return isAdmin ? <AdminLink pending={pendingUsers} /> : null;
}
