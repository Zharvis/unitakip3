import Link from "next/link";
import { Suspense } from "react";
import { LogOut, ShieldCheck } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { signOut } from "@/app/[lang]/login/actions";
import { btn } from "@/components/ui";
import { AppNav, NavLinks } from "@/components/app-nav";
import { LanguageSwitcher } from "@/components/language-switcher";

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
          <div className="ms-auto flex items-center gap-1 text-sm">
            <LanguageSwitcher />
            <Suspense fallback={null}>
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
  const [{ supabase, staff }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const name = staff.fullName || staff.email;
  const isAdmin = staff.role === "admin";
  const { count: pending } = isAdmin
    ? await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "pending")
    : { count: null };
  return (
    <>
      {isAdmin && (
        <Link href="/admin" className={btn.ghost}>
          <ShieldCheck aria-hidden />
          <span className="sr-only sm:not-sr-only">{t("nav.admin")}</span>
          {!!pending && (
            <span
              className="rounded-full bg-warn-soft px-1.5 text-xs font-bold text-warn"
              title={t("nav.pendingUsers", { count: pending })}
            >
              {pending}
            </span>
          )}
        </Link>
      )}
      <span className="hidden max-w-56 truncate px-1 text-mute 2xl:inline">
        {staff.role === "admin" ? t("nav.adminUser", { name }) : name}
      </span>
      <form action={signOut}>
        <button
          type="submit"
          className={btn.ghost}
          title={`${t("nav.signOut")} · ${staff.role === "admin" ? t("nav.adminUser", { name }) : name}`}
        >
          <LogOut aria-hidden />
          <span className="sr-only xl:not-sr-only">{t("nav.signOut")}</span>
        </button>
      </form>
    </>
  );
}
