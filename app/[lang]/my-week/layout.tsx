import Link from "next/link";
import { Suspense, cache } from "react";
import { requireStudent } from "@/lib/auth";
import { check } from "@/lib/action";
import { getI18n } from "@/lib/i18n/server";
import { AppNav, NavLinks } from "@/components/app-nav";
import { UserMenu } from "@/components/user-menu";

/**
 * The Student account shell: the same top bar and phone tab bar as the staff app, with the
 * student's two sections (My week, their uni plan) and an account menu holding only their
 * name, language and sign-out. Students never see the staff sections.
 */
export default function MyWeekLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-30 bg-surface/90 shadow-[var(--shadow-bar)] backdrop-blur-md">
        <div className="mx-auto flex max-w-[90rem] items-center gap-x-4 xl:gap-x-6 px-4 py-2.5 sm:px-6 lg:px-7">
          <Link href="/my-week" className="text-xl font-bold tracking-[-0.01em] text-pine">
            unitakip
          </Link>
          <Suspense fallback={<NavLinks variant="tabs" section="student" />}>
            <AppNav variant="tabs" section="student" />
          </Suspense>
          <div className="ms-auto flex items-center">
            <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
              <StudentMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[90rem] flex-1 px-4 py-5 sm:px-6 lg:px-7">{children}</main>
      <Suspense fallback={<NavLinks variant="bar" section="student" />}>
        <AppNav variant="bar" section="student" />
      </Suspense>
    </>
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
  return <UserMenu name={name} email={email} sections={false} />;
}
