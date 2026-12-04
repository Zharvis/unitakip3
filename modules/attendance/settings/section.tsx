import { Archive, ArchiveRestore } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ColorPicker } from "@/components/color-picker";
import {
  AddRow,
  EditorAction,
  EditorActions,
  EditorDeleteAction,
  EditorForm,
  EditorMoveAction,
  SettingsRow,
} from "@/components/settings-editor";
import { EntrySummary, SettingSummary, SettingsEmpty, SettingsGroup, SettingsGroups } from "@/components/settings-layout";
import { Badge, Dot, input, label } from "@/components/ui";
import { DEFAULT_MARK_COLOR } from "@/lib/color-swatches";
import type { I18n } from "@/lib/i18n/core";
import type { SettingsSectionProps } from "@/modules/registry";
import { board } from "@/modules/schedules";
import * as lists from "../lists";
import { isPinnedMark } from "../marking";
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
  setRateLevels,
  updateMark,
} from "./actions";
import { BandsField } from "./bands-field";
import { MarkFields, WeightField } from "./mark-fields";

type Action = Parameters<typeof ActionForm>[0]["action"];

/**
 * Attendance's category of Settings: the Roll call titles, the Roll call marks and the Attendance rate.
 * Everyone reads them; admins add, rename (and recolour and recode marks), reorder, retire or bring
 * back, and delete entries behind each row's Edit button (the Server Actions check it again). The seeded
 * marks can't be retired or deleted, and an entry a Roll call uses can only be retired. A mark's
 * editor also sets its Mark weight (present's and absent's are fixed; ADR 0010) and its Mark
 * links: the Locations whose Exceptions prefill it (ADR 0009). A third group, "Attendance rate",
 * holds the Rate band levels, which admins set with one two-handle slider.
 */
export async function AttendanceSettings({ supabase, i18n, viewer }: SettingsSectionProps) {
  const { t } = i18n;
  const isAdmin = viewer.role === "admin";
  const [titles, marks, links, locations, levels] = await Promise.all([
    lists.titles(supabase),
    lists.weightedMarks(supabase),
    lists.markLocations(supabase),
    board.locations(supabase),
    lists.rateLevels(supabase),
  ]);
  const locationName = new Map(locations.map((l) => [l.id, l.name]));
  // Which mark each linked Location is linked to.
  const linkedTo = new Map([...links].flatMap(([markId, ids]) => ids.map((id) => [id, markId] as const)));
  const markName = new Map(marks.map((m) => [m.id, m.name]));
  // Only admins get an editor, so only they need to know what can't be deleted.
  const [usedTitles, usedMarks] = isAdmin
    ? await Promise.all([
        lists.usedTitles(supabase, titles.map((e) => e.id)),
        lists.usedMarks(supabase, marks.map((e) => e.id)),
      ])
    : [new Set<number>(), new Set<number>()];
  // Present and absent come first and don't move, so the first other mark (at this index) can't move up.
  const firstOtherMarkIndex = marks.filter(isPinnedMark).length;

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
                      <MarkFields entry={mark} nameCaption={t("attendance.settings.markName")} />
                      <ColourField t={t} defaultValue={mark.color} />
                      <WeightField weight={mark.weight} fixed={isPinnedMark(mark)} />
                      <LinksField
                        t={t}
                        locations={locations.map((l) => {
                          const other = linkedTo.get(l.id);
                          return {
                            ...l,
                            checked: other === mark.id,
                            takenBy: other !== undefined && other !== mark.id ? (markName.get(other) ?? null) : null,
                          };
                        })}
                      />
                    </EditorForm>
                    <EntryActions
                      t={t}
                      entry={mark}
                      first={i === firstOtherMarkIndex}
                      last={i === marks.length - 1}
                      actions={{
                        move: isPinnedMark(mark) ? undefined : moveMark,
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
                <Badge>{mark.code}</Badge>
                <span className="font-medium">{mark.name}</span>
                {mark.retiredAt && <Badge>{t("attendance.settings.retired")}</Badge>}
                <span className="text-sm text-mute">
                  {mark.weight === null
                    ? t("attendance.settings.notCounted")
                    : t("attendance.settings.weightSummary", { weight: mark.weight / 100 })}
                </span>
                {links.has(mark.id) && (
                  <span className="text-sm text-mute">
                    {t("attendance.settings.prefilledAt", {
                      locations: links.get(mark.id)!.map((id) => locationName.get(id) ?? "—").join(", "),
                    })}
                  </span>
                )}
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
                <MarkFields
                  takenCodes={marks.map((m) => m.code)}
                  nameCaption={t("common.name")}
                  namePlaceholder={t("attendance.settings.markPlaceholder")}
                />
                <ColourField t={t} defaultValue={DEFAULT_MARK_COLOR} />
              </EditorForm>
            }
          />
        )}
      </SettingsGroup>

      <SettingsGroup id="rate" title={t("attendance.settings.rate")} description={t("attendance.settings.rateNote")}>
        <SettingsRow
          id="rate-bands"
          editLabel={t("settings.editEntry", { name: t("attendance.settings.bands") })}
          editor={
            isAdmin ? (
              <EditorForm action={setRateLevels}>
                <BandsField levels={levels} />
              </EditorForm>
            ) : undefined
          }
        >
          <SettingSummary
            label={t("attendance.settings.bands")}
            value={t("attendance.settings.bandsSummary", { lower: levels.lower / 100, upper: levels.upper / 100 })}
          />
        </SettingsRow>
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

/**
 * A mark's Mark links in its editor: every Location, checked when it is linked to this mark. A
 * Location linked to another mark can't be checked here; it names that mark instead.
 */
function LinksField({
  t,
  locations,
}: {
  t: I18n["t"];
  locations: readonly { id: number; name: string; color: string | null; checked: boolean; takenBy: string | null }[];
}) {
  return (
    <fieldset className="flex w-full flex-col gap-1.5">
      <legend className={label}>{t("attendance.settings.links")}</legend>
      <p className="text-sm text-mute">{t("attendance.settings.linksNote")}</p>
      <input type="hidden" name="links" value="1" />
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        {locations.map((l) => (
          <label key={l.id} className="inline-flex items-center gap-1.5">
            <input type="checkbox" name="location" value={l.id} defaultChecked={l.checked} disabled={l.takenBy !== null} />
            <Dot color={l.color} />
            {l.name}
            {l.takenBy !== null && <span className="text-mute">{t("attendance.settings.linkedTo", { mark: l.takenBy })}</span>}
          </label>
        ))}
      </div>
    </fieldset>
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
  actions: { move?: Action; retire?: Action; remove?: Action };
  note?: string;
  deleteConfirm: string;
}) {
  const retired = entry.retiredAt !== null;
  return (
    <EditorActions>
      {actions.move && <EditorMoveAction action={actions.move} id={entry.id} first={first} last={last} />}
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
        <EditorDeleteAction
          action={actions.remove}
          id={entry.id}
          confirm={deleteConfirm}
          label={t("attendance.settings.delete")}
        />
      )}
      {note && <p className="w-full text-sm text-mute">{note}</p>}
    </EditorActions>
  );
}
