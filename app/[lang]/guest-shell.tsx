import { Suspense, cache } from "react";
import { requireGuest } from "@/lib/auth";
import { AppShell, ShellSessionSync } from "@/components/app-shell";
import { NotificationBell } from "@/components/notification-bell";
import { PushLocaleSync } from "@/components/push-locale-sync";
import { UserMenu } from "@/components/user-menu";
import { INBOX_HREF } from "@/lib/module-manifest";
import { getVapidPublicKey, unreadCount } from "@/lib/notifications-server";
import { manifests, shellLanding } from "@/modules/registry";

/** Where the wordmark goes: "/", which opens the Guest's first Module. */
const LANDING = shellLanding("guest");

/**
 * The Guest shell (ADR 0021): the same sidebar on a computer and tab bar on phones, holding only the
 * Modules the Guest has access to, their inbox, the account menu and the Facility's name. No Home,
 * search or Onboarding. The (guest) route group's layout.
 */
export function GuestShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      shell="guest"
      landing={LANDING}
      modules={manifests}
      sessionBridge={
        <Suspense fallback={null}>
          <GuestSessionBridge />
        </Suspense>
      }
      bell={
        <Suspense fallback={<NotificationBell href={INBOX_HREF.guest} initialCount={0} live={false} />}>
          <GuestNotificationBell />
        </Suspense>
      }
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <GuestMenu />
        </Suspense>
      }
    >
      {children}
    </AppShell>
  );
}

/** The signed-in Guest and their unread count, loaded once per request. */
const loadGuest = cache(async () => {
  const { supabase, user } = await requireGuest();
  return { ...user, unread: await unreadCount(supabase) };
});

async function GuestSessionBridge() {
  const { moduleAccess, facilityName, unread } = await loadGuest();
  return (
    <>
      <PushLocaleSync />
      <ShellSessionSync
        counts={{}}
        isAdmin={false}
        moduleAccess={moduleAccess}
        pendingUsers={0}
        unread={unread}
        facilityName={facilityName}
      />
    </>
  );
}

async function GuestNotificationBell() {
  const { unread } = await loadGuest();
  return <NotificationBell href={INBOX_HREF.guest} initialCount={unread} />;
}

async function GuestMenu() {
  const { fullName, email, facilityName } = await loadGuest();
  return (
    <UserMenu name={fullName} email={email} facilityName={facilityName} vapidPublicKey={getVapidPublicKey()} />
  );
}
