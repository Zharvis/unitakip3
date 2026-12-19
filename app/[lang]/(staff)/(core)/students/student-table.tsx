"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, CircleCheck, CircleOff, Search, UserMinus, UserPlus, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Toast, type ToastState } from "@/components/toast";
import { callAction } from "@/lib/call-action";
import { GroupFilterSelect } from "@/components/group-filter-select";
import { Badge, Dot, Empty, btn } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectTrigger } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n/client";
import { KIND, kindSections } from "@/lib/group-kind";
import type { GroupSection } from "@/lib/group-sections";
import { ROSTER_FLAGS, type RosterFlag } from "@/lib/roster";
import { foldForSearch } from "@/lib/search";
import { studentHref, studentsHref } from "@/lib/routes";
import type { RosterGroup, RosterStudent } from "@/lib/students";
import type { StudentBadge } from "@/modules/registry";
import { type BulkResult, bulkUpdateStudents, restoreGroupMembers } from "./actions";
import { ScrollArea } from "@/components/ui/scroll-area";

/** One listed student, as `students.list` gives them, with their badges. */
export type StudentRow = RosterStudent & {
  /** The Modules' Student badges (the registry's `studentBadges`), shown next to the name. */
  badges: StudentBadge[];
};

/**
 * The student list with checkboxes; selected students can be added to or removed from a Group or a
 * Club at once (adding to a Group moves them out of their old Group; a removal's toast offers Undo), and admins can activate or
 * deactivate them. The Group filter narrows the list to one Group's or Club's
 * members (in the URL's `group`), and a Needs attention filter to the active students with one flag
 * (in the URL's `attention`), so select-all picks exactly them. The search field narrows the list
 * further by full name as you type and the name column sorts it, both kept in the page only; the
 * selection counts only the students the search shows.
 */
export function StudentTable({
  sections: studentSections,
  groups,
  groupPublicId,
  attention,
  attentionCounts,
  isAdmin,
}: {
  /**
   * The listed students (everyone, or those the Group filter and Needs attention filter keep) by
   * their Group, as `students.list` sections them.
   */
  sections: GroupSection<StudentRow, RosterGroup>[];
  groups: RosterGroup[];
  /** The Group filter (a Group or Club `public_id`) from the URL; null lists everyone. */
  groupPublicId: string | null;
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
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const shownSections = useMemo(
    () => narrowSections(studentSections, query, order, f.compare),
    [studentSections, query, order, f.compare],
  );
  const students = shownSections.flatMap((s) => s.students);
  const headed = studentSections.some((s) => s.group !== null);
  // Everyone listed is active on most days, so the status column only shows when someone is not.
  const withStatus = students.some((s) => !s.isActive);
  const columns = withStatus ? 4 : 3;
  const searching = foldForSearch(query) !== "";
  const toggleOrder = () => setOrder((o) => (o === "asc" ? "desc" : "asc"));
  const sortButton = (
    <Button
      onClick={toggleOrder}
      aria-label={t("students.sortByName")}
      className="inline-flex cursor-pointer items-center gap-1 rounded-md font-bold hover:text-ink"
    >
      {t("students.columns.name")}
      {order === "asc" ? <ArrowUp aria-hidden className="size-3 text-pine" /> : <ArrowDown aria-hidden className="size-3 text-pine" />}
    </Button>
  );
  // Ignore ids of students that are no longer listed (e.g. deleted in another tab).
  const selected = students.filter((s) => picked.has(s.id)).map((s) => s.id);
  const all = students.length > 0 && selected.length === students.length;
  const sections = kindSections(groups).filter((s) => s.items.length > 0);

  const allState = all ? true : selected.length > 0 ? "indeterminate" : false;
  const toggleAll = () => setPicked(all ? new Set() : new Set(students.map((s) => s.id)));

  // A removal from a Group or Club is said in a toast with Undo, like removing one member.
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastId = useRef(0);
  const say = (tone: ToastState["tone"], text: string, onUndo?: () => void) =>
    setToast({ id: ++toastId.current, tone, text, onUndo });
  const removed = (state: BulkResult) => {
    const undo = state.undo;
    if (!undo) return;
    say("ok", t.message(undo.notice), () =>
      startTransition(async () => {
        const back = await callAction(() => restoreGroupMembers(undo.groupId, undo.studentIds));
        if (back?.error) say("error", t.message(back.error));
        else say("ok", t("admin.toast.undone"));
      }),
    );
  };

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
          onSuccess={removed}
          className="sticky top-14 z-10 -mx-4 -mt-4 mb-3 flex flex-wrap items-center gap-2 rounded-t-[var(--radius-room)] border-b border-line bg-sunken px-4 py-2"
        >
          {selected.map((id) => (
            <input key={id} type="hidden" name="student_id" value={id} />
          ))}
          <span className="me-2 text-sm font-bold">{t("students.selection.count", { count: selected.length })}</span>
          {groups.length > 0 && (
            <>
              <Select name="group_id" placeholder={t("students.selection.pickGroup")}>
                <SelectTrigger aria-label={t("students.selection.group")} className="max-w-full" />
                <SelectContent>
                  {sections.map((s) => (
                    <SelectGroup key={s.kind}>
                      <SelectGroupLabel>{t(s.label)}</SelectGroupLabel>
                      {s.items.map((g) => (
                        <SelectItem key={g.id} value={String(g.id)}>
                          {g.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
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
          <Button variant="ghost" onClick={() => setPicked(new Set())} className="ms-auto">
            <X aria-hidden />
            {t("students.selection.clear")}
          </Button>
        </ActionForm>
      )}

      <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-3" aria-busy={filtering}>
        <div className="relative w-full sm:w-64">
          <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("students.searchPlaceholder")}
            aria-label={t("students.search")}
            className="w-full !rounded-full ps-9"
          />
        </div>
        {groups.length > 0 && (
          <div className="max-w-full">
            <GroupFilterSelect
              value={groupPublicId}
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
                  href={studentsHref({ group: groupPublicId, attention: on ? null : flag })}
                  aria-current={on ? "true" : undefined}
                  className={on ? `${btn.secondary} !bg-sunken font-bold text-ink-strong` : btn.secondary}
                >
                  {t(`students.attention.${flag}`)}
                  <span className={count === 0 ? "text-faint" : on ? "" : "text-mute"}>{f.number(count)}</span>
                </Link>
              );
            })}
            {attention !== null && (
              <Link href={studentsHref({ group: groupPublicId, attention: null })} className={btn.ghost}>
                <X aria-hidden />
                {t("students.attention.clear")}
              </Link>
            )}
          </div>
        </div>
      </div>

      {students.length === 0 ? (
        <Empty>
          {searching
            ? t("students.searchEmpty", { query: query.trim() })
            : t(attention === null ? "students.groupFilterEmpty" : "students.attention.empty")}
        </Empty>
      ) : (
        <>
          {/* Mobile stacked list (< md): avoids horizontal overflow on phones */}
          <div className="md:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 text-xs text-mute">
              <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-ink">
                <Checkbox checked={allState} onCheckedChange={toggleAll} />
                <span>{t("students.selection.all")}</span>
              </label>
              {sortButton}
            </div>

            <div className="flex flex-col gap-3">
              {shownSections.map(({ group, students: sectionStudents }) => {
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
                        const dim = s.isActive ? "" : "opacity-50";
                        const clubs = s.groups.filter((g) => g.kind === "club");
                        return (
                          <li
                            key={s.id}
                            className={`flex items-start gap-3 px-4 py-3 ${picked.has(s.id) ? "bg-surface-hover" : ""}`}
                          >
                            <Checkbox
                              aria-label={t("students.selection.select", { name: s.name })}
                              checked={picked.has(s.id)}
                              onCheckedChange={() => toggle(s.id)}
                              className="mt-1"
                            />
                            <div className={`flex min-w-0 flex-1 flex-col gap-1 ${dim}`}>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <Link href={studentHref(s.publicId)} className="min-w-0 break-words font-semibold text-ink hover:underline">
                                  {s.name}
                                </Link>
                                {s.badges.map((b) => (
                                  <Badge key={b.label} tone={b.tone}>
                                    {b.label}
                                  </Badge>
                                ))}
                                {!s.isActive && <Badge>{t("common.inactive")}</Badge>}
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

          {/* Desktop/tablet table (md+): scrolls sideways so intermediate widths stay clean */}
          <ScrollArea axis="horizontal" className="-mx-1 hidden md:flex" contentClassName="px-1">
            <table className="w-full text-sm">
              <thead className="text-xs text-mute">
                <tr>
                  <th scope="col" className="w-8 pb-2 pe-2 text-start">
                    <Checkbox aria-label={t("students.selection.all")} checked={allState} onCheckedChange={toggleAll} />
                  </th>
                  <th
                    scope="col"
                    className="pb-2 pe-3 text-start font-bold"
                    aria-sort={order === "asc" ? "ascending" : "descending"}
                  >
                    {sortButton}
                  </th>
                  <th scope="col" className="pb-2 pe-3 text-start font-bold">
                    {t(KIND.club.label)}
                  </th>
                  {withStatus && (
                    <th scope="col" className="pb-2 text-start font-bold">
                      {t("students.columns.status")}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shownSections.flatMap(({ group, students: sectionStudents }) => [
                  headed && (
                    <tr key={`section-${group?.id ?? "none"}`} className="bg-ground">
                      <th
                        scope="colgroup"
                        colSpan={columns}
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
                    const dim = s.isActive ? "" : "opacity-50";
                    const clubs = s.groups.filter((g) => g.kind === "club");
                    return (
                      <tr key={s.id} className={picked.has(s.id) ? "bg-surface-hover" : ""}>
                        <td className="py-2 pe-2">
                          <Checkbox
                            aria-label={t("students.selection.select", { name: s.name })}
                            checked={picked.has(s.id)}
                            onCheckedChange={() => toggle(s.id)}
                          />
                        </td>
                        <th scope="row" className={`py-2 pe-3 text-start font-normal ${dim}`}>
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <Link href={studentHref(s.publicId)} className="font-medium hover:underline">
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
                        {withStatus && (
                          <td className={`py-2 ${dim}`}>
                            <Badge tone={s.isActive ? "ok" : "neutral"}>
                              {t(s.isActive ? "common.active" : "common.inactive")}
                            </Badge>
                          </td>
                        )}
                      </tr>
                    );
                  }),
                ])}
              </tbody>
            </table>
          </ScrollArea>
        </>
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}

/**
 * The sections as the list shows them: only the students whose full name matches `query` (folded
 * like the shell's search, so case, accents and the Turkish i don't matter), each section sorted
 * by name in `order`, and the sections left empty dropped.
 */
function narrowSections<G>(
  sections: GroupSection<StudentRow, G>[],
  query: string,
  order: "asc" | "desc",
  compare: (a: string, b: string) => number,
): GroupSection<StudentRow, G>[] {
  const q = foldForSearch(query);
  const sign = order === "asc" ? 1 : -1;
  return sections
    .map(({ group, students }) => ({
      group,
      students: students
        .filter((s) => !q || foldForSearch(s.name).includes(q))
        .sort((a, b) => sign * compare(a.name, b.name)),
    }))
    .filter((s) => s.students.length > 0);
}
