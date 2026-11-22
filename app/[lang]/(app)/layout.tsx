import { Suspense, cache } from "react";
import { requireStaff } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { GuideNav, MiniGuideNav } from "@/components/app-nav";
import { UserMenu } from "@/components/user-menu";
import { SiteFooter } from "@/components/site-footer";
import { pendingCount } from "@/lib/uni-plan-submission";

/**
 * The staff shell: top bar with search and account, the guide (full, mini rail or drawer by width).
 * The frame prerenders; the session, counts and current section stream into it.
 */
export default async function AppLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <AppShell
      home="/board"
      search
      guide={
        <Suspense fallback={<GuideNav live={false} />}>
          <SessionGuide />
        </Suspense>
      }
      mini={
        <Suspense fallback={<MiniGuideNav live={false} />}>
          <SessionMiniGuide />
        </Suspense>
      }
      account={
        <Suspense fallback={<div aria-hidden className="size-9 rounded-full bg-sunken" />}>
          <SessionMenu />
        </Suspense>
      }
      menuBadge={
        <Suspense fallback={null}>
          <PendingUsersDot />
        </Suspense>
      }
      footer={<SiteFooter variant="guide" />}
    >
      {children}
    </AppShell>
  );
}

/** The signed-in staff member and the counts the shell shows; loaded once per request. */
const loadSession = cache(async () => {
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";
  const [submissions, { count: pendingUsers }] = await Promise.all([
    pendingCount(supabase),
    isAdmin
      ? supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "pending")
      : { count: null },
  ]);
  return { staff, isAdmin, counts: { submissions: submissions ?? 0, users: pendingUsers ?? 0, isAdmin } };
});

async function SessionGuide() {
  const { counts } = await loadSession();
  return <GuideNav counts={counts} />;
}

async function SessionMiniGuide() {
  const { counts } = await loadSession();
  return <MiniGuideNav counts={counts} />;
}

async function SessionMenu() {
  const { staff, isAdmin } = await loadSession();
  return <UserMenu name={staff.fullName} email={staff.email} isAdmin={isAdmin} />;
}

/** Admins: sign-ins waiting for approval mark the menu button, since Admin lives in the guide. */
async function PendingUsersDot() {
  const { counts } = await loadSession();
  if (!counts.users) return null;
  return <span aria-hidden className="absolute end-1.5 top-1.5 size-2.5 rounded-full bg-warn ring-2 ring-ground" />;
}
