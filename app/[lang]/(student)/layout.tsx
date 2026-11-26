import { Suspense, cache } from "react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { getI18n } from "@/lib/i18n/server";
import { AppShell } from "@/components/app-shell";
import { GuideNav, MiniGuideNav } from "@/components/app-nav";
import { NotificationBell } from "@/components/notification-bell";
import { UserMenu } from "@/components/user-menu";
import { PushLocaleSync } from "@/components/push-locale-sync";
import { SiteFooter } from "@/components/site-footer";
import { unreadCount } from "@/lib/notifications-server";
import { manifests, shellLanding } from "@/modules/registry";

/** The Student account's Home, in the guide. */
const HOME = "/me";

/** Where the wordmark goes: My week, where Student accounts open the app. */
const LANDING = shellLanding("student") ?? HOME;

/**
 * The Student account shell, for every page under `/me`: the same frame as the staff app without
 * search, with Home and the Modules' student sections (Schedules: My week, their uni plan) and an
 * account menu holding only their name, language, theme and sign-out. Students never see the staff
 * sections.
 */
export default function StudentLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      landing={LANDING}
      guide={
        <Suspense fallback={<GuideNav shell="student" home={HOME} modules={manifests} live={false} />}>
          <GuideNav shell="student" home={HOME} modules={manifests} />
        </Suspense>
      }
      mini={
        <Suspense fallback={<MiniGuideNav shell="student" home={HOME} modules={manifests} live={false} />}>
          <MiniGuideNav shell="student" home={HOME} modules={manifests} />
        </Suspense>
      }
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <StudentMenu />
        </Suspense>
      }
      actions={
        <Suspense fallback={<NotificationBell href="/me/inbox" initialCount={0} live={false} />}>
          <StudentNotificationBell />
        </Suspense>
      }
      footer={<SiteFooter variant="guide" />}
    >
      {children}
    </AppShell>
  );
}

/** The signed-in student's name, email and unread count, loaded once per request. */
const loadStudent = cache(async () => {
  const [{ supabase, user, studentId }, { t }] = await Promise.all([requireStudent(), getI18n()]);
  const [{ data }, unread] = await Promise.all([
    supabase
      .from("students")
      .select("first_name, last_name")
      .eq("id", studentId)
      .single()
      .then(check),
    unreadCount(supabase),
  ]);
  return { name: t("common.fullName", { first: data.first_name, last: data.last_name }), email: user.email, unread };
});

async function StudentNotificationBell() {
  const { unread } = await loadStudent();
  return <NotificationBell href="/me/inbox" initialCount={unread} />;
}

async function StudentMenu() {
  const { name, email } = await loadStudent();
  return (
    <>
      <PushLocaleSync />
      <UserMenu name={name} email={email} notificationsHref="/me/inbox/settings" />
    </>
  );
}
