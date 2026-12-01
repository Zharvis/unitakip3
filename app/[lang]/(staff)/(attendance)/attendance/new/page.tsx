import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { UserError, parseId } from "@/lib/action";
import { requireStaff } from "@/lib/auth";
import { getGroups } from "@/lib/groups";
import { getI18n, pageTitle } from "@/lib/i18n/server";
import * as lists from "@/modules/attendance/lists";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { board } from "@/modules/schedules";
import { ListSkeleton } from "@/components/skeleton";
import { Card, Notice, PageHeader, backLink } from "@/components/ui";
import { StartForm, type ScopeChoice } from "./start-form";

export const generateMetadata = pageTitle("attendance.start.title");

type Props = PageProps<"/[lang]/attendance/new">;

/**
 * The start step: a title chip, then how the students are chosen (`?scope=` everyone, group,
 * club, location or selection, with `?group=` for a Group or Club and `?location=` for the
 * Location the board expects them at now), then the adjustable checklist. The scope lives in the
 * URL, so changing it fills the checklist anew.
 */
export default async function NewRollCallPage({ searchParams }: Props) {
  const { t } = await getI18n();
  return (
    <>
      <Link href="/attendance" className={`${backLink} mb-2`}>
        <ArrowLeft aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("attendance.start.back")}
      </Link>
      <PageHeader title={t("attendance.start.title")} />
      <Suspense fallback={<ListSkeleton label={t("common.loading")} />}>
        <Start searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** The scope the URL asks for; anything unknown is everyone. */
function scopeFrom(sp: Awaited<Props["searchParams"]>): ScopeChoice {
  const kind = sp.scope;
  const param = (name: string) => parseId(typeof sp[name] === "string" ? sp[name] : undefined);
  if (kind === "selection") return { kind };
  if (kind === "group" || kind === "club") return { kind, id: param("group") };
  if (kind === "location") return { kind, id: param("location") };
  return { kind: "everyone" };
}

async function Start({ searchParams }: Pick<Props, "searchParams">) {
  const [{ supabase }, { t }, sp] = await Promise.all([requireStaff(), getI18n(), searchParams]);
  const scope = scopeFrom(sp);
  const [titles, groups, locations, candidates] = await Promise.all([
    lists.titles(supabase),
    getGroups(supabase),
    board.locations(supabase),
    rollCalls.activeStudents(supabase),
  ]);
  const active = lists.active(titles);
  if (active.length === 0) {
    return (
      <Card>
        <Notice tone="amber">{t("attendance.start.noTitles")}</Notice>
      </Card>
    );
  }

  // A Group, Club or Location that isn't one (deleted, or a hand-made URL) chooses nobody.
  const asked: rollCalls.Scope | null = "id" in scope ? (scope.id === null ? null : { kind: scope.kind, id: scope.id }) : scope;
  const chosen = asked
    ? await rollCalls.scopeStudents(supabase, asked).catch((e: unknown) => {
        if (e instanceof UserError) return [];
        throw e;
      })
    : [];

  return (
    <StartForm
      titles={active.map(({ id, name }) => ({ id, name }))}
      groups={groups}
      locations={locations}
      scope={scope}
      candidates={candidates}
      chosen={chosen}
    />
  );
}
