import Link from "next/link";
import { Suspense } from "react";
import { Layers, LayoutDashboard, LogOut, MapPin, Settings, Users } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { btn } from "@/components/ui";

const NAV = [
  { href: "/", label: "Live board", icon: LayoutDashboard },
  { href: "/students", label: "Students", icon: Users },
  { href: "/groups", label: "Groups", icon: Layers },
  { href: "/locations", label: "Locations", icon: MapPin },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export default function AppLayout({ children }: LayoutProps<"/">) {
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
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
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
  const { staff } = await requireStaff();
  return (
    <>
      <span className="text-slate-500">
        {staff.fullName || staff.email}
        {staff.role === "admin" && " · admin"}
      </span>
      <form action={signOut}>
        <button type="submit" className={btn.secondary}>
          <LogOut aria-hidden />
          Sign out
        </button>
      </form>
    </>
  );
}
