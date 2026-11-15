import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { getLocations, getSeasons, getSettings } from "@/lib/data";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, btn, input, label } from "@/components/ui";
import { WeeklyPlan } from "@/components/weekly-plan";
import {
  addGroupEntries,
  addMember,
  deleteGroup,
  deleteGroupEntry,
  removeMember,
  updateGroup,
} from "../actions";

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
  const { id } = await params;
  const { season: seasonParam } = await searchParams;
  const { supabase, staff } = await requireStaff();
  const isAdmin = staff.role === "admin";

  const { data: group } = check(
    await supabase
      .from("groups")
      .select("*, group_members(student:students(id, first_name, last_name, class_label))")
      .eq("id", id)
      .maybeSingle(),
  );
  if (!group) notFound();

  const [settings, seasons, locations, students] = await Promise.all([
    getSettings(supabase),
    getSeasons(supabase),
    getLocations(supabase),
    supabase.from("students").select("id, first_name, last_name").eq("is_active", true).order("last_name").then(check),
  ]);

  const seasonId =
    (typeof seasonParam === "string" && seasons.some((s) => s.id === seasonParam) && seasonParam) ||
    settings.active_season_id ||
    seasons[0]?.id;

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
        <Link href="/groups" className="text-sm text-slate-500 hover:underline">
          ← Groups
        </Link>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Dot color={group.color} />
          {group.name}
        </h1>
      </div>

      <Card title="Weekly plan per season">
        {seasons.length === 0 ? (
          <Empty>
            No seasons yet. An admin can add them in <Link href="/settings" className="underline">Settings</Link>.
          </Empty>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2">
              {seasons.map((s) => (
                <Link
                  key={s.id}
                  href={`/groups/${id}?season=${s.id}`}
                  scroll={false}
                  className={s.id === seasonId ? btn.primary : btn.secondary}
                >
                  {s.name}
                  {s.id === settings.active_season_id && <span className="text-xs opacity-70">(active)</span>}
                </Link>
              ))}
            </div>
            {seasonId !== settings.active_season_id && (
              <p className="mb-3 text-sm text-slate-500">
                You’re editing a season that isn’t active. The board won’t use it until that season is switched on.
              </p>
            )}
            <WeeklyPlan
              key={seasonId}
              entries={entries}
              locations={locations}
              owner={{ group_id: id, season_id: seasonId! }}
              addAction={addGroupEntries}
              deleteAction={deleteGroupEntry}
              defaultTitle={group.name}
            />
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
                  {m.class_label && <span className="text-xs text-slate-500">{m.class_label}</span>}
                  <ActionForm action={removeMember} className="ml-auto">
                    <input type="hidden" name="group_id" value={id} />
                    <input type="hidden" name="student_id" value={m.id} />
                    <SubmitButton variant="danger">Remove</SubmitButton>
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
              <SubmitButton variant="secondary">Add</SubmitButton>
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
              <SubmitButton variant="secondary">Save</SubmitButton>
            </ActionForm>
            <ActionForm
              action={deleteGroup}
              confirm="Delete this group with all its seasonal plans?"
              className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800"
            >
              <input type="hidden" name="id" value={id} />
              <SubmitButton variant="danger">Delete group</SubmitButton>
            </ActionForm>
          </Card>
        )}
      </div>
    </div>
  );
}
