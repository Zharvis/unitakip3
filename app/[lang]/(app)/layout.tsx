import Link from "next/link";
import { Suspense } from "react";
import { History, Layers, LayoutDashboard, LogOut, MapPin, Settings, ShieldCheck, Users } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { signOut } from "@/app/[lang]/login/actions";
import { btn } from "@/components/ui";
import { LanguageSwitcher } from "@/components/language-switcher";

const NAV = [
  { href: "/", label: "nav.board", icon: LayoutDashboard },
  { href: "/students", label: "nav.students", icon: Users },
  { href: "/groups", label: "nav.groups", icon: Layers },
  { href: "/locations", label: "nav.locations", icon: MapPin },
  { href: "/history", label: "nav.history", icon: History },
  { href: "/settings", label: "nav.settings", icon: Settings },
] as const;

export default async function AppLayout({ children }: LayoutProps<"/[lang]">) {
  const { t } = await getI18n();
  return (
    <>
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" className="font-semibold">
            unitakip
          </Link>
          <nav className="flex flex-wrap gap-1 text-sm">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={btn.ghost}>
                <n.icon aria-hidden />
                {t(n.label)}
              </Link>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-3 text-sm">
            <LanguageSwitcher />
            <Suspense fallback={null}>
              <CurrentUser />
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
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
        <Link href="/admin" className={btn.secondary}>
          <ShieldCheck aria-hidden />
          {t("nav.admin")}
          {!!pending && (
            <span
              className="rounded-full bg-amber-500 px-1.5 text-xs font-semibold text-white"
              title={t("nav.pendingUsers", { count: pending })}
            >
              {pending}
            </span>
          )}
        </Link>
      )}
      <span className="text-slate-500">{staff.role === "admin" ? t("nav.adminUser", { name }) : name}</span>
      <form action={signOut}>
        <button type="submit" className={btn.secondary}>
          <LogOut aria-hidden />
          {t("nav.signOut")}
        </button>
      </form>
    </>
  );
}
