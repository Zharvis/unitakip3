"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CircleCheck, CircleOff, UserMinus, UserPlus, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { Badge, Dot, Empty, btn, input } from "@/components/ui";
import { useI18n } from "@/lib/i18n/client";
import { KIND, kindSections, type GroupKind } from "@/lib/group-kind";
import { ROSTER_FLAGS, type RosterFlag } from "@/lib/roster-attention";
import { sectionStudentRows } from "@/lib/student-rows";
import { studentHref, studentsHref } from "@/lib/routes";
import type { StudentBadge } from "@/modules/registry";
import { bulkUpdateStudents } from "./actions";

export type StudentRow = {
  id: number;
  first_name: string;
  last_name: string;
  is_active: boolean;
  /** The student's Group (used to subdivide the list) and Clubs (shown in the Clubs column). */
  groups: { id: number; name: string; color: string | null; kind: GroupKind }[];
  /** The Modules' Student badges (the registry's `studentBadges`), shown next to the name. */
  badges: StudentBadge[];
};

/**
 * The student list with checkboxes; selected students can be added to or removed from a Group or a
 * Club at once (adding to a Group moves them out of their old Group), and admins can activate or
 * deactivate them. The Group filter narrows the list to one Group's or Club's
 * members (in the URL's `group`), and a Needs attention filter to the active students with one flag
 * (in the URL's `attention`), so select-all picks exactly them.
 */
export function StudentTable({
  students,
  groups,
  groupId,
  attention,
  attentionCounts,
  isAdmin,
}: {
  /** The listed students: everyone, or those the Group filter and Needs attention filter keep. */
  students: StudentRow[];
  groups: { id: number; name: string; color: string | null; kind: GroupKind }[];
  /** The Group filter (a Group or Club id) from the URL; null lists everyone. */
  groupId: number | null;
  /** The Needs attention filter from the URL; null for none. */
  attention: RosterFlag | null;
  /** How many students (within the Group filter) have each flag. */
  attentionCounts: Record<RosterFlag, number>;
  isAdmin: boolean;
}) {
  const { t, f } = useI18n();
  const router = useRouter();
  const [filtering, startFilter] = useTransition();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const namedStudents = students.map((s) => ({
    ...s,
    name: t("common.fullName", { first: s.first_name, last: s.last_name }),
  }));
  const studentSections = sectionStudentRows(namedStudents, groups, f.compare);
  const headed = studentSections.some((s) => s.group !== null);
  // Ignore ids of students that are no longer listed (e.g. deleted in another tab).
  const selected = students.filter((s) => picked.has(s.id)).map((s) => s.id);
  const all = students.length > 0 && selected.length === students.length;
  const sections = kindSections(groups).filter((s) => s.items.length > 0);

  const toggle = (id: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      {selected.length > 0 && (
        <ActionForm
          action={bulkUpdateStudents}
          className="sticky top-14 z-10 -mx-4 -mt-4 mb-3 flex flex-wrap items-center gap-2 rounded-t-[var(--radius-room)] border-b border-line bg-sunken px-4 py-2"
        >
          {selected.map((id) => (
            <input key={id} type="hidden" name="student_id" value={id} />
          ))}
          <span className="me-2 text-sm font-bold">{t("students.selection.count", { count: selected.length })}</span>
          {groups.length > 0 && (
            <>
              <select name="group_id" aria-label={t("students.selection.group")} defaultValue="" className={`${input} max-w-full`}>
                <option value="" disabled>
                  {t("students.selection.pickGroup")}
                </option>
                {sections.map((s) => (
                  <optgroup key={s.kind} label={t(s.label)}>
                    {s.items.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <SubmitButton variant="secondary" name="op" value="add_group">
                <UserPlus aria-hidden />
                {t("students.selection.addToGroup")}
              </SubmitButton>
              <SubmitButton variant="secondary" name="op" value="remove_group">
                <UserMinus aria-hidden />
                {t("students.selection.removeFromGroup")}
              </SubmitButton>
            </>
          )}
          {isAdmin && (
            <>
              <SubmitButton variant="ghost" name="op" value="activate">
                <CircleCheck aria-hidden />
                {t("students.selection.activate")}
              </SubmitButton>
              <SubmitButton variant="ghost" name="op" value="deactivate">
                <CircleOff aria-hidden />
                {t("students.selection.deactivate")}
              </SubmitButton>
            </>
          )}
          <button type="button" onClick={() => setPicked(new Set())} className={`${btn.ghost} ms-auto`}>
            <X aria-hidden />
            {t("students.selection.clear")}
          </button>
        </ActionForm>
      )}

      <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-3" aria-busy={filtering}>
        {groups.length > 0 && (
          <div className="max-w-full">
            <GroupFilterSelect
              value={groupId}
              groups={groups}
              onChange={(g) => startFilter(() => router.push(studentsHref({ group: g, attention })))}
            />
          </div>
        )}
        <div role="group" aria-labelledby="attention-label" className="flex min-w-0 max-w-full flex-col gap-1">
          <span id="attention-label" className="text-xs font-bold text-mute">
            {t("students.attention.title")}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {ROSTER_FLAGS.map((flag) => {
              const on = attention === flag;
              const count = attentionCounts[flag];
              return (
                <Link
                  key={flag}
                  // Picking the active filter again clears it.
                  href={studentsHref({ group: groupId, attention: on ? null : flag })}
                  aria-current={on ? "true" : undefined}
                  className={on ? `${btn.secondary} !bg-sunken font-bold text-ink-strong` : btn.secondary}
                >
                  {t(`students.attention.${flag}`)}
                  <span className={count === 0 ? "text-faint" : on ? "" : "text-mute"}>{f.number(count)}</span>
                </Link>
              );
            })}
            {attention !== null && (
              <Link href={studentsHref({ group: groupId, attention: null })} className={btn.ghost}>
                <X aria-hidden />
                {t("students.attention.clear")}
              </Link>
            )}
          </div>
        </div>
      </div>

      {students.length === 0 ? (
        <Empty>{t(attention === null ? "students.groupFilterEmpty" : "students.attention.empty")}</Empty>
      ) : (
        <>
          {/* Mobile stacked list (< md): avoids horizontal overflow on phones */}
          <div className="md:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 text-xs text-mute">
              <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-ink">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = selected.length > 0 && !all;
                  }}
                  onChange={() => setPicked(all ? new Set() : new Set(students.map((s) => s.id)))}
                  className="cursor-pointer"
                />
                <span>{t("students.selection.all")}</span>
              </label>
            </div>

            <div className="flex flex-col gap-3">
              {studentSections.map(({ group, students: sectionStudents }) => {
                const heading = group?.name ?? t("students.groups.noGroup");
                return (
                  <section key={group?.id ?? "none"} aria-label={headed ? heading : undefined}>
                    {headed && (
                      <h2 className="-mx-4 flex items-center gap-1.5 bg-ground px-4 pt-3 pb-1.5 text-xs font-bold text-mute">
                        {group && <Dot color={group.color} />}
                        <span className="truncate">{heading}</span>
                        <span className="font-normal text-faint">{f.number(sectionStudents.length)}</span>
                      </h2>
                    )}
                    <ul className="-mx-4 divide-y divide-line text-sm">
                      {sectionStudents.map((s) => {
                        const dim = s.is_active ? "" : "opacity-50";
                        const clubs = s.groups.filter((g) => g.kind === "club");
                        return (
                          <li
                            key={s.id}
                            className={`flex items-start gap-3 px-4 py-3 ${picked.has(s.id) ? "bg-surface-hover" : ""}`}
                          >
                            <input
                              type="checkbox"
                              aria-label={t("students.selection.select", { name: s.name })}
                              checked={picked.has(s.id)}
                              onChange={() => toggle(s.id)}
                              className="mt-1 shrink-0 cursor-pointer"
                            />
                            <div className={`flex min-w-0 flex-1 flex-col gap-1 ${dim}`}>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <Link href={studentHref(s.id)} className="min-w-0 break-words font-semibold text-ink hover:underline">
                                  {s.name}
                                </Link>
                                {s.badges.map((b) => (
                                  <Badge key={b.label} tone={b.tone}>
                                    {b.label}
                                  </Badge>
                                ))}
                                {!s.is_active && <Badge>{t("common.inactive")}</Badge>}
                              </div>

                              {clubs.length > 0 && (
                                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink">
                                  {clubs.map((g) => (
                                    <span key={g.id} className="inline-flex min-w-0 items-center gap-1">
                                      <Dot color={g.color} />
                                      <span className="truncate">{g.name}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          </div>

          {/* Desktop/tablet table (md+): wrapped in overflow-x-auto so intermediate widths stay clean */}
          <div className="-mx-1 hidden overflow-x-auto px-1 md:block">
            <table className="w-full text-sm">
              <thead className="text-start text-xs text-mute">
                <tr>
                  <th scope="col" className="w-8 pb-2 pe-2">
                    <input
                      type="checkbox"
                      aria-label={t("students.selection.all")}
                      checked={all}
                      ref={(el) => {
                        if (el) el.indeterminate = selected.length > 0 && !all;
                      }}
                      onChange={() => setPicked(all ? new Set() : new Set(students.map((s) => s.id)))}
                      className="cursor-pointer"
                    />
                  </th>
                  <th scope="col" className="pb-2 pe-3 font-bold">
                    {t("students.columns.name")}
                  </th>
                  <th scope="col" className="pb-2 pe-3 font-bold">
                    {t(KIND.club.label)}
                  </th>
                  <th scope="col" className="pb-2 font-bold">{t("students.columns.status")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {studentSections.flatMap(({ group, students: sectionStudents }) => [
                  headed && (
                    <tr key={`section-${group?.id ?? "none"}`} className="bg-ground">
                      <th
                        scope="colgroup"
                        colSpan={4}
                        className="px-2 pt-3 pb-1.5 text-start text-xs font-bold text-mute"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {group && <Dot color={group.color} />}
                          <span className="truncate">{group?.name ?? t("students.groups.noGroup")}</span>
                          <span className="font-normal text-faint">{f.number(sectionStudents.length)}</span>
                        </span>
                      </th>
                    </tr>
                  ),
                  ...sectionStudents.map((s) => {
                    const dim = s.is_active ? "" : "opacity-50";
                    const clubs = s.groups.filter((g) => g.kind === "club");
                    return (
                      <tr key={s.id} className={picked.has(s.id) ? "bg-surface-hover" : ""}>
                        <td className="py-2 pe-2">
                          <input
                            type="checkbox"
                            aria-label={t("students.selection.select", { name: s.name })}
                            checked={picked.has(s.id)}
                            onChange={() => toggle(s.id)}
                            className="cursor-pointer"
                          />
                        </td>
                        <th scope="row" className={`py-2 pe-3 text-start font-normal ${dim}`}>
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <Link href={studentHref(s.id)} className="font-medium hover:underline">
                              {s.name}
                            </Link>
                            {s.badges.map((b) => (
                              <Badge key={b.label} tone={b.tone}>
                                {b.label}
                              </Badge>
                            ))}
                          </span>
                        </th>
                        <td className={`py-2 pe-3 ${dim}`}>
                          <div className="flex flex-wrap gap-2">
                            {clubs.map((g) => (
                              <span key={g.id} className="inline-flex items-center gap-1">
                                <Dot color={g.color} />
                                {g.name}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className={`py-2 ${dim}`}>
                          <Badge tone={s.is_active ? "ok" : "neutral"}>
                            {t(s.is_active ? "common.active" : "common.inactive")}
                          </Badge>
                        </td>
                      </tr>
                    );
                  }),
                ])}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
