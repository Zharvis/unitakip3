import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check, parseId } from "@/lib/action";
import { getSeasons, getSettings } from "@/lib/data";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, backLink, btn, input, label } from "@/components/ui";
import { WeekView } from "@/components/weekly-plan";
import { SeasonTabs, resolveSeason } from "../season-tabs";
import { addMember, deleteGroup, removeMember, updateGroup } from "../actions";

export const metadata: Metadata = { title: "Group" };

type Props = PageProps<"/groups/[id]">;

export default function GroupPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <Group params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Group({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const id = parseId((await params).id);
  if (id === null) notFound();
  const { season: seasonParam } = await searchParams;
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";

  const { data: group } = check(
    await supabase
      .from("groups")
      .select("*, group_members(student:students(id, first_name, last_name))")
      .eq("id", id)
      .maybeSingle(),
  );
  if (!group) notFound();

  const [settings, seasons, students] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    supabase.from("students").select("id, first_name, last_name").eq("is_active", true).order("last_name").then(check),
  ]);

  const seasonId = resolveSeason(seasons, seasonParam, settings.active_season_id);

  const { data: entries } = seasonId
    ? check(
        await supabase
          .from("group_schedule_entries")
          .select("id, weekday, start_time, end_time, title, location:locations(name, color)")
          .eq("group_id", id)
          .eq("season_id", seasonId),
      )
    : { data: [] };

  const members = group.group_members
    .flatMap((m) => (m.student ? [m.student] : []))
    .sort((a, b) => a.last_name.localeCompare(b.last_name));
  const memberIds = new Set(members.map((m) => m.id));
  const nonMembers = students.data.filter((s) => !memberIds.has(s.id));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/groups" className={backLink}>
          <ArrowLeft className="size-4" aria-hidden />
          Groups
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Dot color={group.color} />
          {group.name}
        </h1>
      </div>

      <Card
        title="Weekly plan per season"
        actions={
          seasonId && (
            <Link href={`/groups/${id}/plan?season=${seasonId}`} className={btn.secondary}>
              <Pencil aria-hidden />
              Edit
            </Link>
          )
        }
      >
        {seasons.length === 0 ? (
          <Empty>
            No seasons yet. An admin can add them in <Link href="/settings" className="underline">Settings</Link>.
          </Empty>
        ) : (
          <>
            <SeasonTabs seasons={seasons} current={seasonId} activeId={settings.active_season_id} basePath={`/groups/${id}`} />
            {seasonId !== settings.active_season_id && (
              <p className="mb-3 text-sm text-slate-500">
                This season isn’t active. The board won’t use it until that season is switched on.
              </p>
            )}
            {entries.length === 0 ? <Empty>No entries for this season yet.</Empty> : <WeekView entries={entries} />}
          </>
        )}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title={<>Members <Badge>{members.length}</Badge></>}>
          {members.length === 0 ? (
            <Empty>No members yet.</Empty>
          ) : (
            <ul className="mb-4 flex flex-col divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-2 py-1.5">
                  <Link href={`/students/${m.id}`} className="hover:underline">
                    {m.last_name}, {m.first_name}
                  </Link>
                  <ActionForm action={removeMember} className="ml-auto">
                    <input type="hidden" name="group_id" value={id} />
                    <input type="hidden" name="student_id" value={m.id} />
                    <SubmitButton variant="dangerIcon" title="Remove member">
                      <Trash2 aria-hidden />
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          {nonMembers.length > 0 && (
            <ActionForm action={addMember} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="group_id" value={id} />
              <select name="student_id" required className={`${input} flex-1`} defaultValue="">
                <option value="" disabled>
                  Add a student…
                </option>
                {nonMembers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.last_name}, {s.first_name}
                  </option>
                ))}
              </select>
              <SubmitButton variant="secondary">
                <Plus aria-hidden />
                Add
              </SubmitButton>
            </ActionForm>
          )}
        </Card>

        {isAdmin && (
          <Card title="Details">
            <ActionForm action={updateGroup} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={id} />
              <label className={label}>
                Name
                <input name="name" required defaultValue={group.name} className={input} />
              </label>
              <label className={label}>
                Colour
                <input name="color" type="color" defaultValue={group.color ?? "#94a3b8"} className={`${input} h-9 w-14 p-1`} />
              </label>
              <label className={`${label} basis-full`}>
                Description
                <input name="description" defaultValue={group.description ?? ""} className={input} />
              </label>
              <SubmitButton variant="secondary">
                <Save aria-hidden />
                Save
              </SubmitButton>
            </ActionForm>
            <ActionForm
              action={deleteGroup}
              confirm="Delete this group with all its seasonal plans?"
              className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800"
            >
              <input type="hidden" name="id" value={id} />
              <SubmitButton variant="danger">
                <Trash2 aria-hidden />
                Delete group
              </SubmitButton>
            </ActionForm>
          </Card>
        )}
      </div>
    </div>
  );
}
