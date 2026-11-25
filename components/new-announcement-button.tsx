"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import type { ActionState } from "@/lib/action";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  type AnnouncementAudience,
  type AnnouncementGroupRef,
} from "@/lib/announcements";
import { kindSections } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AnnouncementShowUntilField } from "@/components/announcement-show-until-field";
import { Dialog } from "@/components/dialog";
import { btn, input, label } from "@/components/ui";

type Props = {
  groups: readonly AnnouncementGroupRef[];
  onCreate: (prev: ActionState, form: FormData) => Promise<ActionState>;
};

export function NewAnnouncementButton({ groups, onCreate }: Props) {
  const { t, f } = useI18n();
  const [open, setOpen] = useState(false);
  const [audience, setAudience] = useState<AnnouncementAudience>("everyone");

  const sections = useMemo(
    () => kindSections([...groups].sort((a, b) => f.compare(a.name, b.name))).filter((s) => s.items.length > 0),
    [groups, f],
  );

  function close() {
    setOpen(false);
    setAudience("everyone");
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={btn.primary}>
        <Plus aria-hidden />
        {t("announcements.new")}
      </button>

      {open && (
        <Dialog title={t("announcements.composeTitle")} onClose={close}>
          <ActionForm
            action={onCreate}
            resetOnSuccess
            onSuccess={close}
            className="flex flex-col gap-3"
          >
            <label className={label}>
              {t("announcements.titleLabel")}
              <input
                type="text"
                name="title"
                required
                maxLength={ANNOUNCEMENT_TITLE_MAX}
                placeholder={t("announcements.titlePlaceholder")}
                className={input}
                autoFocus
              />
            </label>

            <label className={label}>
              {t("announcements.bodyLabel")}
              <textarea
                name="body"
                required
                rows={5}
                maxLength={ANNOUNCEMENT_BODY_MAX}
                placeholder={t("announcements.bodyPlaceholder")}
                className={`${input} min-h-28 resize-y`}
              />
            </label>

            <label className={label}>
              {t("announcements.audienceLabel")}
              <select
                name="audience_type"
                value={audience}
                onChange={(e) => setAudience(e.target.value as AnnouncementAudience)}
                className={input}
              >
                {ANNOUNCEMENT_AUDIENCES.map((value) => (
                  <option key={value} value={value}>
                    {t(`announcements.audience.${value}`)}
                  </option>
                ))}
              </select>
            </label>

            {audience === "group" &&
              (sections.length === 0 ? (
                <p className="text-sm text-mute">{t("announcements.noGroups")}</p>
              ) : (
                <label className={label}>
                  {t("announcements.groupLabel")}
                  <select name="group_id" required defaultValue="" className={input}>
                    <option value="" disabled>
                      {t("announcements.pickGroup")}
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
                </label>
              ))}

            <AnnouncementShowUntilField />

            <div className="mt-1 flex justify-end gap-2">
              <button type="button" onClick={close} className={btn.ghost}>
                {t("common.cancel")}
              </button>
              <SubmitButton
                variant="primary"
                disabled={audience === "group" && sections.length === 0}
              >
                {t("announcements.post")}
              </SubmitButton>
            </div>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
