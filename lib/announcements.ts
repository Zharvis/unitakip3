// Pure, client-safe types, constants, and validation for Core Announcements (ADR 0006).
import { UserError } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";

export type AnnouncementAudience = "everyone" | "all_students" | "all_staff" | "group";

export const ANNOUNCEMENT_AUDIENCES = [
  "everyone",
  "all_students",
  "all_staff",
  "group",
] as const satisfies readonly AnnouncementAudience[];

export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_BODY_MAX = 4000;
export const PINNED_ANNOUNCEMENTS_LIMIT = 3;

export type AnnouncementGroupRef = {
  id: number;
  name: string;
  color: string | null;
  kind: GroupKind;
};

export type AnnouncementView = {
  id: number;
  title: string;
  body: string;
  audienceType: AnnouncementAudience;
  group: AnnouncementGroupRef | null;
  authorName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AnnouncementEditInput = {
  title: string;
  body: string;
};

export type ValidatedAnnouncementEditInput = {
  title: string;
  body: string;
};

export type AnnouncementInput = AnnouncementEditInput & {
  audienceType: unknown;
  groupId: number | null;
};

export type ValidatedAnnouncementInput = ValidatedAnnouncementEditInput & {
  audienceType: AnnouncementAudience;
  groupId: number | null;
};

export function isAnnouncementAudience(value: unknown): value is AnnouncementAudience {
  return typeof value === "string" && (ANNOUNCEMENT_AUDIENCES as readonly string[]).includes(value);
}

/**
 * Returns true when an Announcement has been edited after it was posted (`updatedAt > createdAt`).
 */
export function isAnnouncementEdited(
  item: Pick<AnnouncementView, "createdAt" | "updatedAt">,
): boolean {
  return Date.parse(item.updatedAt) > Date.parse(item.createdAt);
}

/**
 * Normalises and validates an Announcement's title and plain-text body for in-place editing.
 * Throws a `UserError` with a localised message key on invalid input.
 */
export function validateAnnouncementEditInput(
  input: AnnouncementEditInput,
): ValidatedAnnouncementEditInput {
  const title = input.title.replace(/\r\n?/g, "\n").trim();
  if (title.length === 0) {
    throw new UserError("errors.titleRequired");
  }
  if (title.length > ANNOUNCEMENT_TITLE_MAX) {
    throw new UserError("announcements.errors.titleTooLong", { max: ANNOUNCEMENT_TITLE_MAX });
  }

  const body = input.body.replace(/\r\n?/g, "\n").trim();
  if (body.length === 0) {
    throw new UserError("announcements.errors.bodyRequired");
  }
  if (body.length > ANNOUNCEMENT_BODY_MAX) {
    throw new UserError("announcements.errors.bodyTooLong", { max: ANNOUNCEMENT_BODY_MAX });
  }

  return { title, body };
}

/**
 * Normalises and validates an Announcement's title, plain-text body, audience, and Group/Club
 * pairing. Throws a `UserError` with a localised message key on invalid input.
 */
export function validateAnnouncementInput(input: AnnouncementInput): ValidatedAnnouncementInput {
  const { title, body } = validateAnnouncementEditInput(input);

  if (!isAnnouncementAudience(input.audienceType)) {
    throw new UserError("errors.invalidSelection");
  }

  if (input.audienceType === "group") {
    if (
      input.groupId === null ||
      !Number.isSafeInteger(input.groupId) ||
      input.groupId < 1
    ) {
      throw new UserError("errors.pickGroup");
    }
    return { title, body, audienceType: "group", groupId: input.groupId };
  }

  if (input.groupId !== null) {
    throw new UserError("errors.invalidSelection");
  }

  return { title, body, audienceType: input.audienceType, groupId: null };
}
