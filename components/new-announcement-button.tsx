"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import {
  ANNOUNCEMENT_AUDIENCES,
  isAnnouncementAudience,
  type AnnouncementAudience,
  type AnnouncementGroupRef,
} from "@/lib/announcements";
import { kindSections } from "@/lib/group-kind";
import { useI18n } from "@/lib/i18n/client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import {
  AnnouncementFormFields,
  type AnnouncementFormAction,
} from "@/components/announcement-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/toast-host";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";

type Props = {
  groups: readonly AnnouncementGroupRef[];
  onCreate: AnnouncementFormAction;
};

export function NewAnnouncementButton({ groups, onCreate }: Props) {
  const { t, f } = useI18n();
  const say = useToast();
  const [open, setOpen] = useState(false);
  const [audience, setAudience] = useState<AnnouncementAudience>("everyone");

  const sections = useMemo(
    () => kindSections(groups.toSorted((a, b) => f.compare(a.name, b.name))).filter((s) => s.items.length > 0),
    [groups, f],
  );

  function close() {
    setOpen(false);
    setAudience("everyone");
  }

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        {t("announcements.new")}
      </Button>

      {open && (
        <Dialog title={t("announcements.composeTitle")} onClose={close}>
          <ActionForm
            action={onCreate}
            resetOnSuccess
            onSuccess={() => {
              close();
              say("ok", t("announcements.posted"));
            }}
            className="flex flex-col gap-3"
          >
            <AnnouncementFormFields
              audienceField={
                <>
                  <Field>
                    <FieldLabel>{t("announcements.audienceLabel")}</FieldLabel>
                    <Select
                      name="audience_type"
                      value={audience}
                      onValueChange={(value) => {
                        if (isAnnouncementAudience(value)) setAudience(value);
                      }}
                    >
                      <SelectTrigger />
                      <SelectContent>
                        {ANNOUNCEMENT_AUDIENCES.map((value) => (
                          <SelectItem key={value} value={value}>
                            {t(`announcements.audience.${value}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {audience === "everyone" && (
                      <FieldDescription>{t("announcements.everyoneHint")}</FieldDescription>
                    )}
                  </Field>

                  {audience === "group" &&
                    (sections.length === 0 ? (
                      <p className="text-sm text-mute">{t("announcements.noGroups")}</p>
                    ) : (
                      <Field>
                        <FieldLabel>{t("announcements.groupLabel")}</FieldLabel>
                        <Select name="group_id" required placeholder={t("announcements.pickGroup")}>
                          <SelectTrigger />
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
                      </Field>
                    ))}
                </>
              }
            />

            <div className="mt-1 flex justify-end gap-2">
              <Button variant="ghost" onClick={close}>
                {t("common.cancel")}
              </Button>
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
