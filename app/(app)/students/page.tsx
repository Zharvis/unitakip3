import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireStaff } from "@/lib/auth";
import { check } from "@/lib/action";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, PageHeader, input, label } from "@/components/ui";
import { createStudent } from "./actions";

export const metadata: Metadata = { title: "Students" };

export default function StudentsPage() {
  return (
    <>
      <PageHeader title="Students" />
      <Suspense fallback={<Empty>Loading…</Empty>}>
        <StudentList />
      </Suspense>
    </>
  );
}

async function StudentList() {
  const { supabase, staff } = await requireStaff();
  const { data: students } = check(
    await supabase
      .from("students")
      .select("id, first_name, last_name, class_label, is_active, outside_paused, group_members(groups(id, name, color)), student_schedule_entries(count)")
      .order("is_active", { ascending: false })
      .order("last_name")
      .order("first_name"),
  );

  return (
    <div className="flex flex-col gap-6">
      {staff.role === "admin" && (
        <Card title="Add student">
          <ActionForm action={createStudent} className="flex flex-wrap items-end gap-3">
            <label className={label}>
              First name
              <input name="first_name" required className={input} />
            </label>
            <label className={label}>
              Last name
              <input name="last_name" required className={input} />
            </label>
            <label className={label}>
              Class
              <input name="class_label" placeholder="e.g. 9b" className={`${input} w-24`} />
            </label>
            <SubmitButton>Add</SubmitButton>
          </ActionForm>
        </Card>
      )}

      <Card>
        {students.length === 0 ? (
          <Empty>No students yet.</Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="pb-2 font-medium">Name</th>
                <th className="pb-2 font-medium">Class</th>
                <th className="pb-2 font-medium">Groups</th>
                <th className="pb-2 font-medium">Plan entries</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {students.map((s) => (
                <tr key={s.id} className={s.is_active ? "" : "opacity-50"}>
                  <td className="py-2">
                    <Link href={`/students/${s.id}`} className="font-medium hover:underline">
                      {s.last_name}, {s.first_name}
                    </Link>
                  </td>
                  <td className="py-2">{s.class_label}</td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-2">
                      {s.group_members.map(
                        (m) =>
                          m.groups && (
                            <span key={m.groups.id} className="inline-flex items-center gap-1">
                              <Dot color={m.groups.color} />
                              {m.groups.name}
                            </span>
                          ),
                      )}
                    </div>
                  </td>
                  <td className="py-2">{s.student_schedule_entries[0]?.count ?? 0}</td>
                  <td className="py-2">
                    <div className="flex gap-1">
                      {!s.is_active && <Badge>inactive</Badge>}
                      {s.outside_paused && <Badge tone="amber">plan paused</Badge>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
