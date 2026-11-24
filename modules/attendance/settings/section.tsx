import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Dot, Empty, input, label } from "@/components/ui";
import type { I18n } from "@/lib/i18n/core";
import type { SettingsSectionProps } from "@/modules/registry";
import * as lists from "../lists";
import {
  addMark,
  addTitle,
  deleteMark,
  deleteTitle,
  moveMark,
  moveTitle,
  renameTitle,
  retireMark,
  retireTitle,
  updateMark,
} from "./actions";

type Action = Parameters<typeof ActionForm>[0]["action"];

/**
 * Attendance's section of Settings: the Roll call titles and the Roll call marks. Admins add,
 * rename (and recolour marks), reorder, retire or bring back, and delete entries (the Server
 * Actions check it again); other staff read them. The seeded marks can't be retired or deleted,
 * and a used entry can't be deleted, only retired.
 */
export async function AttendanceSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t } = i18n;
  const isAdmin = viewer.role === "admin";
  const [titles, marks] = await Promise.all([lists.titles(supabase), lists.marks(supabase)]);

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card title={t("attendance.settings.titles")}>
        <p className="mb-3 text-sm text-mute">{t("attendance.settings.titlesNote")}</p>
        {titles.length === 0 ? (
          <Empty>{t("attendance.settings.noTitles")}</Empty>
        ) : (
          <ul className={`flex flex-col divide-y divide-line text-sm ${isAdmin ? "mb-4" : ""}`}>
            {titles.map((title, i) =>
              isAdmin ? (
                <AdminRow
                  key={title.id}
                  t={t}
                  entry={title}
                  first={i === 0}
                  last={i === titles.length - 1}
                  actions={{ move: moveTitle, retire: retireTitle, remove: deleteTitle }}
                  deleteConfirm={t("attendance.settings.deleteTitleConfirm", { name: title.name })}
                >
                  <ActionForm key={title.name} action={renameTitle} className="flex min-w-0 items-center gap-1">
                    <input type="hidden" name="id" value={title.id} />
                    <input
                      name="name"
                      required
                      defaultValue={title.name}
                      aria-label={t("attendance.settings.titleName")}
                      className={`${input} w-48 min-w-0 font-medium`}
                    />
                    <SubmitButton variant="ghostIcon" title={t("common.save")}>
                      <Save aria-hidden />
                    </SubmitButton>
                  </ActionForm>
                </AdminRow>
              ) : (
                <li key={title.id} className="flex items-center gap-2 py-2">
                  <span className="font-medium">{title.name}</span>
                  {title.retiredAt && <Badge>{t("attendance.settings.retired")}</Badge>}
                </li>
              ),
            )}
          </ul>
        )}
        {isAdmin ? (
          <ActionForm action={addTitle} resetOnSuccess className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
            <label className={label}>
              {t("common.name")}
              <input name="name" required placeholder={t("attendance.settings.titlePlaceholder")} className={input} />
            </label>
            <SubmitButton>
              <Plus aria-hidden />
              {t("attendance.settings.addTitle")}
            </SubmitButton>
          </ActionForm>
        ) : (
          <p className="mt-4 text-sm text-mute">{t("settings.adminOnly")}</p>
        )}
      </Card>

      <Card title={t("attendance.settings.marks")}>
        <p className="mb-3 text-sm text-mute">{t("attendance.settings.marksNote")}</p>
        <ul className={`flex flex-col divide-y divide-line text-sm ${isAdmin ? "mb-4" : ""}`}>
          {marks.map((mark, i) =>
            isAdmin ? (
              <AdminRow
                key={mark.id}
                t={t}
                entry={mark}
                first={i === 0}
                last={i === marks.length - 1}
                actions={{ move: moveMark, ...(mark.key ? {} : { retire: retireMark, remove: deleteMark }) }}
                deleteConfirm={t("attendance.settings.deleteMarkConfirm", { name: mark.name })}
              >
                <ActionForm key={`${mark.name}${mark.color}`} action={updateMark} className="flex min-w-0 items-center gap-1">
                  <input type="hidden" name="id" value={mark.id} />
                  <input
                    name="color"
                    type="color"
                    defaultValue={mark.color}
                    aria-label={t("common.colour")}
                    className={`${input} h-9 w-12 shrink-0 p-1`}
                  />
                  <input
                    name="name"
                    required
                    defaultValue={mark.name}
                    aria-label={t("attendance.settings.markName")}
                    className={`${input} w-40 min-w-0 font-medium`}
                  />
                  <SubmitButton variant="ghostIcon" title={t("common.save")}>
                    <Save aria-hidden />
                  </SubmitButton>
                </ActionForm>
                {mark.key && <Badge tone="blue">{t("attendance.settings.seeded")}</Badge>}
              </AdminRow>
            ) : (
              <li key={mark.id} className="flex items-center gap-2 py-2">
                <Dot color={mark.color} />
                <span className="font-medium">{mark.name}</span>
                {mark.retiredAt && <Badge>{t("attendance.settings.retired")}</Badge>}
              </li>
            ),
          )}
        </ul>
        {isAdmin && (
          <ActionForm action={addMark} resetOnSuccess className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
            <label className={label}>
              {t("common.name")}
              <input name="name" required placeholder={t("attendance.settings.markPlaceholder")} className={input} />
            </label>
            <label className={label}>
              {t("common.colour")}
              <input name="color" type="color" defaultValue="#64748b" className={`${input} h-9 w-14 p-1`} />
            </label>
            <SubmitButton>
              <Plus aria-hidden />
              {t("attendance.settings.addMark")}
            </SubmitButton>
          </ActionForm>
        )}
      </Card>
    </div>
  );
}

/**
 * One entry of a list, for admins: its edit form (`children`), then moving it up or down,
 * retiring it or bringing it back, and deleting it, each where `actions` allows.
 */
function AdminRow({
  t,
  entry,
  first,
  last,
  actions,
  deleteConfirm,
  children,
}: {
  t: I18n["t"];
  entry: lists.ListEntry;
  first: boolean;
  last: boolean;
  actions: { move: Action; retire?: Action; remove?: Action };
  deleteConfirm: string;
  children: React.ReactNode;
}) {
  const retired = entry.retiredAt !== null;
  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5">
      {children}
      {retired && <Badge>{t("attendance.settings.retired")}</Badge>}
      <div className="ms-auto flex items-center">
        <ActionForm action={actions.move} className="flex items-center">
          <input type="hidden" name="id" value={entry.id} />
          <SubmitButton name="direction" value="up" variant="ghostIcon" title={t("attendance.settings.moveUp")} disabled={first}>
            <ArrowUp aria-hidden />
          </SubmitButton>
          <SubmitButton name="direction" value="down" variant="ghostIcon" title={t("attendance.settings.moveDown")} disabled={last}>
            <ArrowDown aria-hidden />
          </SubmitButton>
        </ActionForm>
        {actions.retire && (
          <ActionForm action={actions.retire}>
            <input type="hidden" name="id" value={entry.id} />
            <input type="hidden" name="retired" value={String(!retired)} />
            <SubmitButton variant="ghostIcon" title={t(retired ? "attendance.settings.restore" : "attendance.settings.retire")}>
              {retired ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            </SubmitButton>
          </ActionForm>
        )}
        {actions.remove && (
          <ActionForm action={actions.remove} confirm={deleteConfirm}>
            <input type="hidden" name="id" value={entry.id} />
            <SubmitButton variant="dangerIcon" title={t("attendance.settings.delete")}>
              <Trash2 aria-hidden />
            </SubmitButton>
          </ActionForm>
        )}
      </div>
    </li>
  );
}
