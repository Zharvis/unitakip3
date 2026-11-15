import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus } from "lucide-react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Dot, Empty, PageHeader, input, label } from "@/components/ui";
import { createGroup } from "./actions";

export const metadata: Metadata = { title: "Groups" };

export default function GroupsPage() {
  return (
    <>
      <PageHeader title="Activity groups" />
      <Suspense fallback={<Empty>Loading…</Empty>}>
        <GroupList />
      </Suspense>
    </>
  );
}

async function GroupList() {
  const { supabase, staff } = await requireStaff();
  const { data: groups } = check(
    await supabase
      .from("groups")
      .select("id, name, color, description, group_members(count), group_schedule_entries(season_id)")
      .order("name"),
  );

  return (
    <div className="flex flex-col gap-6">
      {staff.role === "admin" && (
        <Card title="Add group">
          <ActionForm action={createGroup} className="flex flex-wrap items-end gap-3">
            <label className={label}>
              Name
              <input name="name" required className={input} />
            </label>
            <label className={label}>
              Colour
              <input name="color" type="color" defaultValue="#16a34a" className={`${input} h-9 w-14 p-1`} />
            </label>
            <label className={label}>
              Description
              <input name="description" placeholder="optional" className={input} />
            </label>
            <SubmitButton>
              <Plus aria-hidden />
              Add
            </SubmitButton>
          </ActionForm>
        </Card>
      )}

      {groups.length === 0 ? (
        <Empty>No groups yet.</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => {
            const seasons = new Set(g.group_schedule_entries.map((e) => e.season_id)).size;
            return (
              <Link
                key={g.id}
                href={`/groups/${g.id}`}
                className="rounded-lg border border-slate-200 bg-white p-4 hover:border-slate-400 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Dot color={g.color} />
                  {g.name}
                </div>
                {g.description && <p className="mt-1 text-sm text-slate-500">{g.description}</p>}
                <p className="mt-2 text-xs text-slate-500">
                  {g.group_members[0]?.count ?? 0} members · plans for {seasons} season{seasons === 1 ? "" : "s"}
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
