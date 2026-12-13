import { Suspense, cache } from "react";
import { requireStudent } from "@/lib/auth";
import { grantsOf } from "@/lib/access";
import { check } from "@/lib/action";
import { getI18n } from "@/lib/i18n/server";
import { AppShell, ShellSessionSync } from "@/components/app-shell";
import { NotificationBell } from "@/components/notification-bell";
import { UserMenu } from "@/components/user-menu";
import { PushLocaleSync } from "@/components/push-locale-sync";
import { OnboardingDialog } from "@/components/onboarding-dialog";
import * as onboarding from "@/lib/onboarding";
import { SiteFooter } from "@/components/site-footer";
import { getVapidPublicKey, unreadCount } from "@/lib/notifications-server";
import { manifests, shellLanding } from "@/modules/registry";

/** The Student account's Home, first in its drawer. */
const HOME = "/me";

/** Where the wordmark goes: Home, where Student accounts open the app (ADR 0012). */
const LANDING = shellLanding("student") ?? HOME;

/**
 * The Student account shell: the same fixed sidebar on a computer and floating five-tab bar on phones,
 * without search, scoped strictly to Student sections, plus those of the grants the account holds
 * (a Roll call taker's Roll calls, ADR 0008). The (student) route group's layout, and the Roll
 * call taker's side of the (roll-calls) one.
 */
export function StudentShell({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      shell="student"
      landing={LANDING}
      modules={manifests}
      sessionBridge={
        <Suspense fallback={null}>
          <StudentSessionBridge />
        </Suspense>
      }
      bell={
        <Suspense fallback={<NotificationBell href="/me/inbox" initialCount={0} live={false} />}>
          <StudentNotificationBell />
        </Suspense>
      }
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <StudentMenu />
        </Suspense>
      }
      footer={<SiteFooter variant="guide" />}
    >
      {children}
    </AppShell>
  );
}

/** The signed-in student's name, email, grants and unread count, loaded once per request. */
const loadStudent = cache(async () => {
  const [{ supabase, user, studentId }, { t }] = await Promise.all([requireStudent(), getI18n()]);
  const [{ data }, unread, welcome] = await Promise.all([
    supabase
      .from("students")
      .select("first_name, last_name")
      .eq("id", studentId)
      .single()
      .then(check),
    unreadCount(supabase),
    onboarding.needsOnboarding(supabase),
  ]);
  return {
    firstName: data.first_name,
    welcome,
    name: t("common.fullName", { first: data.first_name, last: data.last_name }),
    email: user.email,
    grants: grantsOf(user),
    unread,
  };
});

async function StudentSessionBridge() {
  const { unread, grants } = await loadStudent();
  return <ShellSessionSync counts={{}} isAdmin={false} grants={grants} pendingUsers={0} unread={unread} />;
}

async function StudentNotificationBell() {
  const { unread } = await loadStudent();
  return <NotificationBell href="/me/inbox" initialCount={unread} />;
}

async function StudentMenu() {
  const { name, email, firstName, welcome } = await loadStudent();
  return (
    <>
      <PushLocaleSync />
      {welcome && <OnboardingDialog shell="student" name={firstName} />}
      <UserMenu
        name={name}
        email={email}
        notificationsHref="/me/inbox/settings"
        vapidPublicKey={getVapidPublicKey()}
      />
    </>
  );
}
