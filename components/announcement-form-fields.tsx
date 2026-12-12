"use client";

import type { ReactNode } from "react";
import type { ActionState } from "@/lib/action";
import {
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  type AnnouncementView,
} from "@/lib/announcements";
import { useI18n } from "@/lib/i18n/client";
import { AnnouncementShowUntilField } from "@/components/announcement-show-until-field";
import { Badge, Dot } from "@/components/ui";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";

export type AnnouncementFormAction = (prev: ActionState, form: FormData) => Promise<ActionState>;

/**
 * Shared form fields for composing and editing an Announcement: title, body, an audience slot
 * (selectable on compose, locked badge on edit), and the optional "Show until" calendar date.
 */
export function AnnouncementFormFields({
  defaultTitle,
  defaultBody,
  defaultShowUntil = "",
  audienceField,
}: {
  defaultTitle?: string;
  defaultBody?: string;
  defaultShowUntil?: string;
  audienceField: ReactNode;
}) {
  const { t } = useI18n();

  return (
    <>
      <Field>
        <FieldLabel>{t("announcements.titleLabel")}</FieldLabel>
        <Input
          type="text"
          name="title"
          required
          defaultValue={defaultTitle}
          maxLength={ANNOUNCEMENT_TITLE_MAX}
          placeholder={t("announcements.titlePlaceholder")}
          data-autofocus
        />
      </Field>

      <Field>
        <FieldLabel>{t("announcements.bodyLabel")}</FieldLabel>
        <Textarea
          name="body"
          required
          rows={5}
          defaultValue={defaultBody}
          maxLength={ANNOUNCEMENT_BODY_MAX}
          placeholder={t("announcements.bodyPlaceholder")}
          className="min-h-28 resize-y"
        />
      </Field>

      {audienceField}

      <AnnouncementShowUntilField defaultValue={defaultShowUntil} />
    </>
  );
}

/** Displays an Announcement's audience pill (Group/Club with Dot, Everyone, Staff, or Students). */
export function AnnouncementAudienceBadge({
  item,
  showAllAudienceBadges,
}: {
  item: AnnouncementView;
  showAllAudienceBadges: boolean;
}) {
  const { t } = useI18n();

  if (item.audienceType === "group") {
    if (!item.group) {
      return showAllAudienceBadges ? (
        <Badge tone="slate">{t("announcements.audience.group")}</Badge>
      ) : null;
    }
    const groupLabel =
      item.group.kind === "club"
        ? t("announcements.clubBadge", { name: item.group.name })
        : t("announcements.groupBadge", { name: item.group.name });
    return (
      <Badge tone="slate">
        <span className="inline-flex items-center gap-1.5">
          <Dot color={item.group.color} />
          {groupLabel}
        </span>
      </Badge>
    );
  }

  if (!showAllAudienceBadges) return null;

  if (item.audienceType === "everyone") {
    return <Badge tone="blue">{t("announcements.audience.everyone")}</Badge>;
  }
  if (item.audienceType === "all_staff") {
    return <Badge tone="amber">{t("announcements.audience.all_staff")}</Badge>;
  }
  return <Badge tone="slate">{t("announcements.audience.all_students")}</Badge>;
}
