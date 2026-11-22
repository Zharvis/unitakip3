import { Suspense, cache } from "react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { getI18n } from "@/lib/i18n/server";
import { AppShell } from "@/components/app-shell";
import { GuideNav, MiniGuideNav } from "@/components/app-nav";
import { UserMenu } from "@/components/user-menu";
import { SiteFooter } from "@/components/site-footer";

/**
 * The Student account shell: the same frame as the staff app without search, with the student's
 * two sections (My week, their uni plan) and an account menu holding only their name, language,
 * theme and sign-out. Students never see the staff sections.
 */
export default function MyWeekLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell
      home="/my-week"
      guide={
        <Suspense fallback={<GuideNav section="student" live={false} />}>
          <GuideNav section="student" />
        </Suspense>
      }
      mini={
        <Suspense fallback={<MiniGuideNav section="student" live={false} />}>
          <MiniGuideNav section="student" />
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

/** The signed-in student's name and email, loaded once per request. */
const loadStudent = cache(async () => {
  const [{ supabase, user, studentId }, { t }] = await Promise.all([requireStudent(), getI18n()]);
  const { data } = await supabase
    .from("students")
    .select("first_name, last_name")
    .eq("id", studentId)
    .single()
    .then(check);
  return { name: t("common.fullName", { first: data.first_name, last: data.last_name }), email: user.email };
});

async function StudentMenu() {
  const { name, email } = await loadStudent();
  return <UserMenu name={name} email={email} />;
}
