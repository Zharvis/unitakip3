import Link from "next/link";
import { Suspense } from "react";
import { CalendarClock, Plus } from "lucide-react";
import { isFacilityAdminRole } from "@/lib/access";
import { requireStaff } from "@/lib/auth";
import * as groups from "@/lib/groups";
import { getI18n } from "@/lib/i18n/server";
import { DialogButton, DialogForm } from "@/components/dialog-button";
import { ColorPicker } from "@/components/color-picker";
import { Dot, Empty, PageHeader, label } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DEFAULT_GROUP_COLOR } from "@/lib/color-swatches";
import { TilesSkeleton } from "@/components/skeleton";
import { groupNextSessions, groupSummaries } from "@/modules/registry";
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
  if (!isFacilityAdminRole(staff.role)) return null;
  return (
    <DialogButton label={t(`${ns}.new`)} icon={<Plus aria-hidden />} title={t(`${ns}.new`)}>
      <DialogForm action={createGroup.bind(null, kind)} submit={<><Plus aria-hidden />{t("common.add")}</>}>
        <Field>
          <FieldLabel>{t("common.name")}</FieldLabel>
          <Input name="name" required data-autofocus />
        </Field>
        {/* Not a <label>: a press inside the picker's popup would go to the label's control, its trigger. */}
        <div className={label}>
          <span>{t("common.colour")}</span>
          <ColorPicker defaultValue={DEFAULT_GROUP_COLOR} />
        </div>
        <Field>
          <FieldLabel>{t("common.description")}</FieldLabel>
          <Input name="description" placeholder={t("common.optional")} />
        </Field>
      </DialogForm>
    </DialogButton>
  );
}

async function GroupList({ kind }: { kind: GroupKind }) {
  const { path, ns } = KIND[kind];
  const [{ supabase }, i18n] = await Promise.all([requireStaff(), getI18n()]);
  const { t } = i18n;
  const items = await groups.list(supabase, kind);
  const ids = items.map((g) => g.id);
  const [summaries, nextSessions] = await Promise.all([
    groupSummaries(supabase, i18n, ids),
    groupNextSessions(supabase, i18n, ids),
  ]);

  return (
    <div className="flex flex-col gap-6">
      {items.length === 0 ? (
        <Empty>{t(`${ns}.empty`)}</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((g) => {
            const parts = [t("groups.memberCount", { count: g.memberCount }), ...(summaries.get(g.id) ?? [])];
            const next = nextSessions.get(g.id);
            return (
              <Link
                key={g.id}
                href={`${path}/${g.publicId}`}
                className="room block p-4 transition-shadow hover:shadow-[var(--shadow-card)]"
                style={{ "--c": g.color ?? undefined } as React.CSSProperties}
              >
                <div className="room-ink flex items-center gap-2 text-base font-bold">
                  <Dot color={g.color} />
                  {g.name}
                </div>
                {g.description && <p className="mt-1 text-sm text-mute">{g.description}</p>}
                {next && (
                  <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <CalendarClock aria-hidden className="size-4 shrink-0 text-mute" />
                    <span className="sr-only">{t("groups.nextSessionLabel")}: </span>
                    {next}
                  </p>
                )}
                <p className="mt-2 text-xs font-semibold text-mute">{parts.join(" · ")}</p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
