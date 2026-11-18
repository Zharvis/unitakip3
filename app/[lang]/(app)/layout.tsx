import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { AppNav, NavLinks } from "@/components/app-nav";
import { UserMenu } from "@/components/user-menu";

export default async function AppLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <>
      <header className="sticky top-0 z-30 bg-surface/90 shadow-[var(--shadow-bar)] backdrop-blur-md">
        <div className="mx-auto flex max-w-[90rem] flex-wrap items-center gap-x-4 gap-y-2 xl:gap-x-6 px-4 py-2.5 sm:px-6 lg:px-7">
          <Link href="/" className="text-xl font-bold tracking-[-0.01em] text-pine">
            unitakip
          </Link>
          <Suspense
            fallback={
              <>
                <NavLinks />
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
    </>
  );
}

/** The nav and the account menu, with their counts: pending submissions for staff, pending users for admins. */
async function SessionNav() {
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";
  const [{ count: submissions }, { count: pendingUsers }] = await Promise.all([
    supabase.from("uni_plan_submissions").select("id", { count: "exact", head: true }).eq("status", "pending"),
    isAdmin
      ? supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "pending")
      : { count: null },
  ]);
  return (
    <>
      <AppNav pendingSubmissions={submissions ?? 0} />
      <div className="ms-auto flex items-center">
        <UserMenu name={staff.fullName} email={staff.email} isAdmin={isAdmin} pending={pendingUsers ?? 0} />
      </div>
    </>
  );
}
