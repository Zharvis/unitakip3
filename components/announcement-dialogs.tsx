"use client";

import { Lock } from "lucide-react";
import type { AnnouncementView } from "@/lib/announcements";
import { useI18n } from "@/lib/i18n/client";
import { notifyNotificationsChanged } from "@/lib/notifications";
import { ActionForm, SubmitButton } from "@/components/action-form";
import {
  AnnouncementAudienceBadge,
  AnnouncementFormFields,
  type AnnouncementFormAction,
} from "@/components/announcement-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/toast-host";

export function EditAnnouncementDialog({
  item,
  onEdit,
  onClose,
}: {
  item: AnnouncementView;
  onEdit: AnnouncementFormAction;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const say = useToast();

  return (
    <Dialog title={t("announcements.editTitle")} onClose={onClose}>
      <ActionForm
        key={item.id}
        action={onEdit}
        onSuccess={() => {
          onClose();
          say("ok", t("announcements.saved"));
        }}
        className="flex flex-col gap-3"
      >
        <input type="hidden" name="id" value={item.id} />

        <AnnouncementFormFields
          defaultTitle={item.title}
          defaultBody={item.body}
          defaultShowUntil={item.showUntil ?? ""}
          audienceField={
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-mute">{t("announcements.audienceLabel")}</span>
              <div className="flex flex-wrap items-center gap-2 rounded-[0.75rem] bg-sunken px-3 py-2 text-sm text-mute">
                <Lock aria-hidden className="size-3.5 shrink-0 text-faint" />
                <AnnouncementAudienceBadge item={item} showAllAudienceBadges />
                <span className="text-xs text-faint">{t("announcements.audienceLockedNote")}</span>
              </div>
            </div>
          }
        />

        <div className="mt-1 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <SubmitButton variant="primary">{t("common.save")}</SubmitButton>
        </div>
      </ActionForm>
    </Dialog>
  );
}

export function RemoveAnnouncementDialog({
  item,
  onDelete,
  onClose,
}: {
  item: AnnouncementView;
  onDelete: AnnouncementFormAction;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const say = useToast();

  return (
    <Dialog title={t("announcements.removeTitle")} onClose={onClose}>
      <ActionForm
        key={item.id}
        action={onDelete}
        onSuccess={() => {
          notifyNotificationsChanged();
          onClose();
          say("ok", t("announcements.removed", { title: item.title }));
        }}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="id" value={item.id} />
        <p className="text-sm text-ink">
          {t("announcements.removeConfirm", { title: item.title })}
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} data-autofocus>
            {t("common.cancel")}
          </Button>
          <SubmitButton variant="danger">{t("announcements.removeAction")}</SubmitButton>
        </div>
      </ActionForm>
    </Dialog>
  );
}
