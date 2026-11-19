import Link from "next/link";
import { Suspense, cache } from "react";
import { requireStaff } from "@/lib/auth";
import { AppNav, NavLinks } from "@/components/app-nav";
import { UserMenu } from "@/components/user-menu";
import { pendingCount } from "@/lib/uni-plan-submission";

export default async function AppLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <>
      <header className="sticky top-0 z-30 bg-surface/90 shadow-[var(--shadow-bar)] backdrop-blur-md">
        <div className="mx-auto flex max-w-[90rem] items-center gap-x-4 xl:gap-x-6 px-4 py-2.5 sm:px-6 lg:px-7">
          <Link href="/board" className="text-xl font-bold tracking-[-0.01em] text-pine">
            unitakip
          </Link>
          <Suspense
            fallback={
              <>
                <NavLinks variant="tabs" />
                <div className="ms-auto flex items-center">
                  <div aria-hidden className="size-9 rounded-full bg-sunken" />
                </div>
              </>
            }
          >
            <SessionNav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[90rem] flex-1 px-4 py-5 sm:px-6 lg:px-7">{children}</main>
      {/* Phones: the sections move to a bottom tab bar, within thumb reach. */}
      <Suspense fallback={<NavLinks variant="bar" />}>
        <BottomNav />
      </Suspense>
    </>
  );
}

/** The signed-in staff member and the counts the shell shows; loaded once per request for both navs. */
const loadSession = cache(async () => {
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";
  const [submissions, { count: pendingUsers }] = await Promise.all([
    pendingCount(supabase),
    isAdmin
      ? supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "pending")
      : { count: null },
  ]);
  return { staff, isAdmin, submissions: submissions ?? 0, pendingUsers: pendingUsers ?? 0 };
});

/** The top-bar tabs (from 640px) and the account menu, with their counts. */
async function SessionNav() {
  const { staff, isAdmin, submissions, pendingUsers } = await loadSession();
  return (
    <>
      <AppNav variant="tabs" pendingSubmissions={submissions} />
      <div className="ms-auto flex items-center">
        <UserMenu name={staff.fullName} email={staff.email} isAdmin={isAdmin} pending={pendingUsers} />
      </div>
    </>
  );
}

/** The bottom tab bar on phones, with the pending-submissions count. */
async function BottomNav() {
  const { submissions } = await loadSession();
  return <AppNav variant="bar" pendingSubmissions={submissions} />;
}
