import { Suspense, cache } from "react";
import { requireStaff } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { AdminLink, GuideNav, MiniGuideNav, type GuideEntries } from "@/components/app-nav";
import { UserMenu } from "@/components/user-menu";
import { SiteFooter } from "@/components/site-footer";
import { pendingCount } from "@/lib/uni-plan-submission";
import { check } from "@/lib/action";
import { getI18n } from "@/lib/i18n/server";
import { kindSections, type GroupKind } from "@/lib/group-kind";
import { guideStudentSections } from "@/lib/guide-students";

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

/**
 * The active students (under their Group, Groups A–Z, students A–Z), the Groups and the Clubs,
 * named and sorted as the guide lists them.
 */
async function loadGuideEntries(): Promise<GuideEntries> {
  const [{ supabase }, { t, locale }] = await Promise.all([requireStaff(), getI18n()]);
  const [{ data: students }, { data: groups }] = await Promise.all([
    supabase
      .from("students")
      .select("id, first_name, last_name, uni_plan_submissions(id, status), group_members(groups(id, kind))")
      .eq("is_active", true)
      .eq("uni_plan_submissions.status", "pending")
      .then(check),
    supabase.from("groups").select("id, name, color, kind").then(check),
  ]);
  const collator = new Intl.Collator(locale);
  const initial = (s: string) => s.trim().charAt(0);
  const sections = kindSections(groups);
  const ofKind = (kind: GroupKind) =>
    sections
      .find((s) => s.kind === kind)!
      .items.map((g) => ({ id: g.id, name: g.name, color: g.color }))
      .sort((a, b) => collator.compare(a.name, b.name));
  const groupList = ofKind("group");
  return {
    students: guideStudentSections(
      students.map((s) => ({
        id: s.id,
        name: t("common.fullName", { first: s.first_name, last: s.last_name }),
        initials: (initial(s.first_name) + initial(s.last_name)).toLocaleUpperCase(locale),
        flagged: s.uni_plan_submissions.length > 0,
        // At most one Group; Clubs don't count.
        groupId: s.group_members.find((m) => m.groups?.kind === "group")?.groups?.id ?? null,
      })),
      groupList,
      collator.compare,
    ),
    groups: groupList,
    clubs: ofKind("club"),
  };
}

async function SessionGuide() {
  const [{ counts }, entries] = await Promise.all([loadSession(), loadGuideEntries()]);
  return <GuideNav counts={counts} entries={entries} />;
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
