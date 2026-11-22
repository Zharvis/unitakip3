import { Suspense, cache } from "react";
import { requireStaff } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { AdminLink, GuideNav, MiniGuideNav } from "@/components/app-nav";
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
      actions={
        <Suspense fallback={null}>
          <SessionAdminLink />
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
  return { staff, isAdmin, pendingUsers: pendingUsers ?? 0, counts: { submissions: submissions ?? 0 } };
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
  return <UserMenu name={staff.fullName} email={staff.email} isAdmin={isAdmin} sections />;
}

/** Admin in the top bar, for admins, with the sign-ins waiting for approval. */
async function SessionAdminLink() {
  const { isAdmin, pendingUsers } = await loadSession();
  return isAdmin ? <AdminLink pending={pendingUsers} /> : null;
}
