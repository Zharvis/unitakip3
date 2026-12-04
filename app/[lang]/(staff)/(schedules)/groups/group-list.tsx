import Link from "next/link";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getI18n } from "@/lib/i18n/server";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { ColorPicker } from "@/components/color-picker";
import { Dot, Empty, PageHeader, input, label } from "@/components/ui";
import { DEFAULT_GROUP_COLOR } from "@/lib/color-swatches";
import { TilesSkeleton } from "@/components/skeleton";
import { createGroup } from "./actions";
import { KIND, type GroupKind } from "@/lib/group-kind";

/** The list page of Groups (`/groups`) or Clubs (`/clubs`). */
export async function GroupListPage({ kind }: { kind: GroupKind }) {
  const { t } = await getI18n();
  return (
    <>
      <PageHeader title={t(`${KIND[kind].ns}.title`)}>
        <Suspense fallback={null}>
          <NewGroupButton kind={kind} />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<TilesSkeleton label={t("common.loading")} />}>
        <GroupList kind={kind} />
      </Suspense>
    </>
  );
}

/** For admins: New group / New club, opening its dialog. */
async function NewGroupButton({ kind }: { kind: GroupKind }) {
  const { ns } = KIND[kind];
  const [{ staff }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  if (staff.role !== "admin") return null;
  return (
    <DialogButton label={t(`${ns}.new`)} icon={<Plus aria-hidden />} title={t(`${ns}.new`)}>
      <DialogForm action={createGroup.bind(null, kind)} submit={<><Plus aria-hidden />{t("common.add")}</>}>
        <label className={label}>
          {t("common.name")}
          <input name="name" required data-autofocus className={input} />
        </label>
        <label className={label}>
          {t("common.colour")}
          <ColorPicker defaultValue={DEFAULT_GROUP_COLOR} />
        </label>
        <label className={label}>
          {t("common.description")}
          <input name="description" placeholder={t("common.optional")} className={input} />
        </label>
      </DialogForm>
    </DialogButton>
  );
}

async function GroupList({ kind }: { kind: GroupKind }) {
  const { path, ns } = KIND[kind];
  const [{ supabase }, { t }] = await Promise.all([requireStaff(), getI18n()]);
  const { data: groups } = check(
    await supabase
      .from("groups")
      .select("id, name, color, description, group_members(count), group_schedule_entries(count), group_plan_archives(count)")
      .eq("kind", kind)
      .order("name"),
  );

  return (
    <div className="flex flex-col gap-6">
      {groups.length === 0 ? (
        <Empty>{t(`${ns}.empty`)}</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => {
            const members = g.group_members[0]?.count ?? 0;
            const entries = g.group_schedule_entries[0]?.count ?? 0;
            const archived = g.group_plan_archives[0]?.count ?? 0;
            return (
              <Link
                key={g.id}
                href={`${path}/${g.id}`}
                className="room block p-4 transition-shadow hover:shadow-[var(--shadow-card)]"
                style={{ "--c": g.color ?? undefined } as React.CSSProperties}
              >
                <div className="room-ink flex items-center gap-2 text-base font-bold">
                  <Dot color={g.color} />
                  {g.name}
                </div>
                {g.description && <p className="mt-1 text-sm text-mute">{g.description}</p>}
                <p className="mt-2 text-xs font-semibold text-mute">
                  {t("groups.summary", { members, entries })}
                  {archived > 0 && ` · ${t("groups.archivedCount", { count: archived })}`}
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
