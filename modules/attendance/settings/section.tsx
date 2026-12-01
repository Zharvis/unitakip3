import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ColorPicker } from "@/components/color-picker";
import { AddRow, EditorAction, EditorActions, EditorForm, SettingsRow } from "@/components/settings-editor";
import { EntrySummary, SettingsEmpty, SettingsGroup, SettingsGroups } from "@/components/settings-layout";
import { Badge, Dot, input, label } from "@/components/ui";
import { DEFAULT_MARK_COLOR } from "@/lib/color-swatches";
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
 * Attendance's category of Settings, in two groups: the Roll call titles and the Roll call marks.
 * Everyone reads them; admins add, rename (and recolour marks), reorder, retire or bring back, and
 * delete entries behind each row's Edit button (the Server Actions check it again). The seeded
 * marks can't be retired or deleted, and an entry a Roll call uses can only be retired.
 */
export async function AttendanceSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t } = i18n;
  const isAdmin = viewer.role === "admin";
  const [titles, marks] = await Promise.all([lists.titles(supabase), lists.marks(supabase)]);
  // Only admins get an editor, so only they need to know what can't be deleted.
  const [usedTitles, usedMarks] = isAdmin
    ? await Promise.all([
        lists.usedTitles(supabase, titles.map((e) => e.id)),
        lists.usedMarks(supabase, marks.map((e) => e.id)),
      ])
    : [new Set<number>(), new Set<number>()];

  return (
    <SettingsGroups>
      <SettingsGroup id="titles" title={t("attendance.settings.titles")} description={t("attendance.settings.titlesNote")}>
        {titles.length === 0 && <SettingsEmpty>{t("attendance.settings.noTitles")}</SettingsEmpty>}
        {titles.map((title, i) => {
          const used = usedTitles.has(title.id);
          return (
            <SettingsRow
              key={title.id}
              id={`title-${title.id}`}
              editLabel={t("settings.editEntry", { name: title.name })}
              editor={
                isAdmin ? (
                  <>
                    <EditorForm action={renameTitle}>
                      <input type="hidden" name="id" value={title.id} />
                      <NameField caption={t("attendance.settings.titleName")} defaultValue={title.name} />
                    </EditorForm>
                    <EntryActions
                      t={t}
                      entry={title}
                      first={i === 0}
                      last={i === titles.length - 1}
                      actions={{ move: moveTitle, retire: retireTitle, remove: used ? undefined : deleteTitle }}
                      note={used ? t("attendance.settings.usedNote") : undefined}
                      deleteConfirm={t("attendance.settings.deleteTitleConfirm", { name: title.name })}
                    />
                  </>
                ) : undefined
              }
            >
              <EntrySummary>
                <span className="font-medium">{title.name}</span>
                {title.retiredAt && <Badge>{t("attendance.settings.retired")}</Badge>}
              </EntrySummary>
            </SettingsRow>
          );
        })}
        {isAdmin && (
          <AddRow
            id="add-title"
            label={t("attendance.settings.addTitle")}
            editor={
              <EditorForm action={addTitle} saveLabel={t("common.add")}>
                <NameField caption={t("common.name")} placeholder={t("attendance.settings.titlePlaceholder")} />
              </EditorForm>
            }
          />
        )}
      </SettingsGroup>

      <SettingsGroup id="marks" title={t("attendance.settings.marks")} description={t("attendance.settings.marksNote")}>
        {marks.map((mark, i) => {
          // Why the mark can't be deleted, if it can't: seeded marks can't be retired either.
          const lock = mark.key ? "seeded" : usedMarks.has(mark.id) ? "used" : null;
          return (
            <SettingsRow
              key={mark.id}
              id={`mark-${mark.id}`}
              editLabel={t("settings.editEntry", { name: mark.name })}
              editor={
                isAdmin ? (
                  <>
                    <EditorForm action={updateMark}>
                      <input type="hidden" name="id" value={mark.id} />
                      <NameField caption={t("attendance.settings.markName")} defaultValue={mark.name} />
                      <ColourField t={t} defaultValue={mark.color} />
                    </EditorForm>
                    <EntryActions
                      t={t}
                      entry={mark}
                      first={i === 0}
                      last={i === marks.length - 1}
                      actions={{
                        move: moveMark,
                        retire: lock === "seeded" ? undefined : retireMark,
                        remove: lock ? undefined : deleteMark,
                      }}
                      note={lock ? t(lock === "seeded" ? "attendance.settings.seededNote" : "attendance.settings.usedNote") : undefined}
                      deleteConfirm={t("attendance.settings.deleteMarkConfirm", { name: mark.name })}
                    />
                  </>
                ) : undefined
              }
            >
              <EntrySummary>
                <Dot color={mark.color} />
                <span className="font-medium">{mark.name}</span>
                {mark.retiredAt && <Badge>{t("attendance.settings.retired")}</Badge>}
              </EntrySummary>
            </SettingsRow>
          );
        })}
        {isAdmin && (
          <AddRow
            id="add-mark"
            label={t("attendance.settings.addMark")}
            editor={
              <EditorForm action={addMark} saveLabel={t("common.add")}>
                <NameField caption={t("common.name")} placeholder={t("attendance.settings.markPlaceholder")} />
                <ColourField t={t} defaultValue={DEFAULT_MARK_COLOR} />
              </EditorForm>
            }
          />
        )}
      </SettingsGroup>
    </SettingsGroups>
  );
}

function NameField({ caption, defaultValue, placeholder }: { caption: string; defaultValue?: string; placeholder?: string }) {
  return (
    <label className={label}>
      {caption}
      <input name="name" required defaultValue={defaultValue} placeholder={placeholder} className={input} />
    </label>
  );
}

function ColourField({ t, defaultValue }: { t: I18n["t"]; defaultValue: string }) {
  return (
    <label className={label}>
      {t("common.colour")}
      <ColorPicker defaultValue={defaultValue} />
    </label>
  );
}

/**
 * An entry's rarer actions in its editor: moving it up or down, retiring it or bringing it back,
 * and deleting it, each where `actions` allows; `note` says why one is missing.
 */
function EntryActions({
  t,
  entry,
  first,
  last,
  actions,
  note,
  deleteConfirm,
}: {
  t: I18n["t"];
  entry: lists.ListEntry;
  first: boolean;
  last: boolean;
  actions: { move: Action; retire?: Action; remove?: Action };
  note?: string;
  deleteConfirm: string;
}) {
  const retired = entry.retiredAt !== null;
  return (
    <EditorActions>
      <EditorAction action={actions.move} stayOpen className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={entry.id} />
        <SubmitButton name="direction" value="up" variant="ghost" disabled={first}>
          <ArrowUp aria-hidden />
          {t("attendance.settings.moveUp")}
        </SubmitButton>
        <SubmitButton name="direction" value="down" variant="ghost" disabled={last}>
          <ArrowDown aria-hidden />
          {t("attendance.settings.moveDown")}
        </SubmitButton>
      </EditorAction>
      {actions.retire && (
        <EditorAction action={actions.retire}>
          <input type="hidden" name="id" value={entry.id} />
          <input type="hidden" name="retired" value={String(!retired)} />
          <SubmitButton variant="ghost">
            {retired ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {t(retired ? "attendance.settings.restore" : "attendance.settings.retire")}
          </SubmitButton>
        </EditorAction>
      )}
      {actions.remove && (
        <EditorAction action={actions.remove} confirm={deleteConfirm} className="ms-auto">
          <input type="hidden" name="id" value={entry.id} />
          <SubmitButton variant="danger">
            <Trash2 aria-hidden />
            {t("attendance.settings.delete")}
          </SubmitButton>
        </EditorAction>
      )}
      {note && <p className="w-full text-sm text-mute">{note}</p>}
    </EditorActions>
  );
}
