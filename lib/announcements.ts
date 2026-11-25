// Pure, client-safe types, constants, and validation for Core Announcements (ADR 0006).
import { UserError } from "@/lib/action";
import type { GroupKind } from "@/lib/group-kind";
import type { Shell } from "@/lib/module-manifest";
import { isDayKey, localDayKey } from "@/lib/time";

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

/** Window event dispatched when clicking an Announcement Notification on the current inbox page. */
export const FOCUS_ANNOUNCEMENT_EVENT = "unitakip:focus-announcement";

const ANNOUNCEMENT_HASH_RE = /#announcement-([1-9]\d*)$/;

/** Settle key shared between `createAnnouncement` Notifications and the DB delete trigger. */
export const announcementSettleKey = (id: number) => `announcement:${id}`;

/** URL fragment targeting a pinned Announcement card in the inbox. */
export const announcementHash = (id: number) => `#announcement-${id}`;

/** Shell-aware deep link targeting a pinned Announcement in `/inbox` or `/me/inbox`. */
export const announcementInboxLink = (shell: Shell, id: number) =>
  `${shell === "staff" ? "/inbox" : "/me/inbox"}${announcementHash(id)}`;

/** Parses `#announcement-<id>` (from a URL hash or full link path) into a positive Announcement ID. */
export function parseAnnouncementHash(hashOrLink: string): number | null {
  const match = ANNOUNCEMENT_HASH_RE.exec(hashOrLink);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Dispatches a client-side focus request for a pinned Announcement on the current inbox page. */
export function dispatchFocusAnnouncement(id: number): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<number>(FOCUS_ANNOUNCEMENT_EVENT, { detail: id }));
  }
}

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
  showUntil: string | null;
  authorName: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AnnouncementEditInput = {
  title: string;
  body: string;
  /** Optional inclusive facility-local (`Europe/Berlin`) end date (`"YYYY-MM-DD"`), or `null`/blank for indefinite. */
  showUntil?: string | null;
};

export type ValidatedAnnouncementEditInput = {
  title: string;
  body: string;
  showUntil: string | null;
};

export type FacilityDateOptions = {
  /** Facility-local "today" (`"YYYY-MM-DD"` in `Europe/Berlin`). Overrides `now` when provided. */
  today?: string;
  /** Reference instant used to derive Berlin's calendar date when `today` is omitted (defaults to `new Date()`). */
  now?: Date | string;
};

export type ValidateShowUntilOptions = FacilityDateOptions & {
  /** Existing stored `showUntil` when editing: keeping an unchanged date is allowed. */
  unchangedFrom?: string | null;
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

function facilityToday(options?: FacilityDateOptions): string {
  return options?.today ?? localDayKey(options?.now ?? new Date());
}

/**
 * Returns true when an Announcement with `showUntil` is active on the current Europe/Berlin
 * calendar day (`showUntil === null || showUntil >= today`).
 */
export function isAnnouncementActive(
  showUntil: string | null,
  options?: FacilityDateOptions,
): boolean {
  if (showUntil === null) return true;
  return showUntil >= facilityToday(options);
}

/**
 * Normalises and validates an optional facility-local (`Europe/Berlin`) "Show until" date.
 * Blank / `null` / `undefined` yields `null` (indefinite). Rejects malformed dates and dates
 * earlier than today in Berlin time unless matching `options.unchangedFrom`.
 */
export function validateAnnouncementShowUntil(
  raw: string | null | undefined,
  options?: ValidateShowUntilOptions,
): string | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!isDayKey(trimmed)) {
    throw new UserError("announcements.errors.showUntilInvalid");
  }
  if (options?.unchangedFrom && trimmed === options.unchangedFrom) {
    return trimmed;
  }
  if (trimmed < facilityToday(options)) {
    throw new UserError("announcements.errors.showUntilPast");
  }
  return trimmed;
}

/**
 * Normalises and validates an Announcement's title, plain-text body, and optional "Show until"
 * date for in-place editing. Throws a `UserError` with a localised message key on invalid input.
 */
export function validateAnnouncementEditInput(
  input: AnnouncementEditInput,
  options?: ValidateShowUntilOptions,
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

  const showUntil = validateAnnouncementShowUntil(input.showUntil, options);

  return { title, body, showUntil };
}

/**
 * Normalises and validates an Announcement's title, plain-text body, audience, Group/Club
 * pairing, and optional "Show until" date. Throws a `UserError` with a localised message key on
 * invalid input.
 */
export function validateAnnouncementInput(
  input: AnnouncementInput,
  options?: FacilityDateOptions,
): ValidatedAnnouncementInput {
  const { title, body, showUntil } = validateAnnouncementEditInput(input, options);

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
    return { title, body, audienceType: "group", groupId: input.groupId, showUntil };
  }

  if (input.groupId !== null) {
    throw new UserError("errors.invalidSelection");
  }

  return { title, body, audienceType: input.audienceType, groupId: null, showUntil };
}
