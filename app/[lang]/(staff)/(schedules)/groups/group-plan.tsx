import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parsePublicId } from "@/lib/action";
import { getLocations } from "@/modules/schedules/data";
import * as groupPlan from "@/modules/schedules/group-plan";
import { getI18n } from "@/lib/i18n/server";
import { Card, Dot, backLink, btn } from "@/components/ui";
import { PlanEditor } from "@/modules/schedules/components/plan-editor";
import { SaveStatus, SaveStatusProvider } from "@/modules/schedules/components/save-status";
import { DetailSkeleton } from "@/components/skeleton";
import { addGroupEntries, deleteGroupEntries, updateGroupEntries, updateGroupEntry } from "./plan-actions";
import { ArchivePlanControl } from "./archive-plan-control";
import { EditableArchivedPlansCard } from "./activate-archive-control";
import { KIND, type GroupKind } from "@/lib/group-kind";

type Props = {
  kind: GroupKind;
  params: Promise<{ id: string }>;
};

/** The plan editor of a Group (`/groups/[id]/plan`) or a Club (`/clubs/[id]/plan`). */
export async function GroupPlanPage(props: Props) {
  const { t } = await getI18n();
  return (
    <Suspense fallback={<DetailSkeleton label={t("common.loading")} />}>
      <EditGroupPlan {...props} />
    </Suspense>
  );
}

async function EditGroupPlan({ kind, params }: Props) {
  const { path, ns } = KIND[kind];
  const publicId = parsePublicId((await params).id);
  if (publicId === null) notFound();
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);

  const { data: group } = check(
    await supabase.from("groups").select("id, public_id, name, color").eq("public_id", publicId).eq("kind", kind).maybeSingle(),
  );
  if (!group) notFound();
  const id = group.id;

  const [locations, entries, archives] = await Promise.all([
    getLocations(supabase),
    groupPlan.of(supabase, id),
    groupPlan.archives(supabase, id),
  ]);

  const backHref = `${path}/${group.public_id}`;

  // Every change in the editor saves as it is made; the header says whether it has been.
  return (
    <SaveStatusProvider>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={backHref} className={backLink}>
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
            <Dot color={group.color} />
            {group.name}
          </Link>
          <h1 className="text-2xl font-bold tracking-[-0.01em]">{t(`${ns}.plan.title`)}</h1>
          <div className="ms-auto flex items-center gap-3">
            <SaveStatus />
            <Link href={backHref} className={btn.secondary}>
              <Check aria-hidden />
              {t("common.done")}
            </Link>
          </div>
        </div>

        <Card
          title={t("groups.weeklyPlan")}
          actions={entries.length > 0 ? <ArchivePlanControl groupId={id} /> : undefined}
        >
          <PlanEditor
            entries={entries}
            locations={locations}
            actions={{
              add: addGroupEntries.bind(null, id),
              update: updateGroupEntry,
              updateEach: updateGroupEntries,
              remove: deleteGroupEntries,
            }}
            defaultTitle={group.name}
          />
        </Card>

        {archives.length > 0 && (
          <EditableArchivedPlansCard archives={archives} hasActiveEntries={entries.length > 0} />
        )}
      </div>
    </SaveStatusProvider>
  );
}
