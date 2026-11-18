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
          <Suspense fallback={<NavLinks />}>
            <AppNav />
          </Suspense>
          <div className="ms-auto flex items-center">
            <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
              <CurrentUser />
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[90rem] flex-1 px-4 py-5 sm:px-6 lg:px-7">{children}</main>
    </>
  );
}

async function CurrentUser() {
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";
  const { count: pending } = isAdmin
    ? await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "pending")
    : { count: null };
  return <UserMenu name={staff.fullName} email={staff.email} isAdmin={isAdmin} pending={pending ?? 0} />;
}
