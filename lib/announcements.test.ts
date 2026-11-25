import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_TITLE_MAX,
  PINNED_ANNOUNCEMENTS_LIMIT,
  announcementHash,
  announcementInboxLink,
  announcementSettleKey,
  isAnnouncementActive,
  isAnnouncementAudience,
  isAnnouncementEdited,
  parseAnnouncementHash,
  validateAnnouncementEditInput,
  validateAnnouncementInput,
  validateAnnouncementShowUntil,
} from "@/lib/announcements";

function expectUserError(fn: () => unknown, key: string, values?: Record<string, unknown>) {
  try {
    fn();
    expect.unreachable(`Expected UserError("${key}")`);
  } catch (err) {
    expect(err).toBeInstanceOf(UserError);
    const ue = err as UserError;
    expect(ue.key).toBe(key);
    if (values !== undefined) {
      expect(ue.values).toEqual(values);
    }
  }
}

describe("Announcements validation and constants", () => {
  it("exposes the four fixed audiences and UI limits", () => {
    expect(ANNOUNCEMENT_AUDIENCES).toEqual(["everyone", "all_students", "all_staff", "group"]);
    expect(ANNOUNCEMENT_TITLE_MAX).toBe(120);
    expect(ANNOUNCEMENT_BODY_MAX).toBe(4000);
    expect(PINNED_ANNOUNCEMENTS_LIMIT).toBe(3);

    expect(isAnnouncementAudience("everyone")).toBe(true);
    expect(isAnnouncementAudience("all_students")).toBe(true);
    expect(isAnnouncementAudience("all_staff")).toBe(true);
    expect(isAnnouncementAudience("group")).toBe(true);
    expect(isAnnouncementAudience("student")).toBe(false);
    expect(isAnnouncementAudience("")).toBe(false);
    expect(isAnnouncementAudience(null)).toBe(false);
  });

  it("trims title and body while preserving internal line breaks and normalising CRLF", () => {
    const result = validateAnnouncementInput({
      title: "  Quiet hours reminder  \n",
      body: "\n  Line one\r\nLine two\n\n- Bullet  \r\n",
      audienceType: "everyone",
      groupId: null,
    });

    expect(result).toEqual({
      title: "Quiet hours reminder",
      body: "Line one\nLine two\n\n- Bullet",
      audienceType: "everyone",
      groupId: null,
      showUntil: null,
    });
  });

  it("accepts exact upper length bounds for title (120) and body (4000)", () => {
    const title = "a".repeat(120);
    const body = "b".repeat(4000);

    const result = validateAnnouncementInput({
      title: `  ${title}  `,
      body: `\n${body}\n`,
      audienceType: "all_staff",
      groupId: null,
    });

    expect(result.title).toHaveLength(120);
    expect(result.body).toHaveLength(4000);
  });

  it("rejects blank or over-length title", () => {
    expectUserError(
      () => validateAnnouncementInput({ title: "   \n\t ", body: "Valid", audienceType: "everyone", groupId: null }),
      "errors.titleRequired",
    );
    expectUserError(
      () => validateAnnouncementInput({ title: "x".repeat(121), body: "Valid", audienceType: "everyone", groupId: null }),
      "announcements.errors.titleTooLong",
      { max: 120 },
    );
  });

  it("rejects blank or over-length body", () => {
    expectUserError(
      () => validateAnnouncementInput({ title: "Valid", body: " \r\n\t ", audienceType: "everyone", groupId: null }),
      "announcements.errors.bodyRequired",
    );
    expectUserError(
      () => validateAnnouncementInput({ title: "Valid", body: "y".repeat(4001), audienceType: "everyone", groupId: null }),
      "announcements.errors.bodyTooLong",
      { max: 4000 },
    );
  });

  it("enforces audience and groupId pairing", () => {
    expectUserError(
      () => validateAnnouncementInput({ title: "Hi", body: "Body", audienceType: "unknown", groupId: null }),
      "errors.invalidSelection",
    );

    // group audience requires a positive integer groupId
    expectUserError(
      () => validateAnnouncementInput({ title: "Hi", body: "Body", audienceType: "group", groupId: null }),
      "errors.pickGroup",
    );
    expectUserError(
      () => validateAnnouncementInput({ title: "Hi", body: "Body", audienceType: "group", groupId: 0 }),
      "errors.pickGroup",
    );
    expectUserError(
      () => validateAnnouncementInput({ title: "Hi", body: "Body", audienceType: "group", groupId: -5 }),
      "errors.pickGroup",
    );
    expectUserError(
      () => validateAnnouncementInput({ title: "Hi", body: "Body", audienceType: "group", groupId: 1.5 }),
      "errors.pickGroup",
    );

    const groupResult = validateAnnouncementInput({
      title: "Club meeting",
      body: "Room 3",
      audienceType: "group",
      groupId: 42,
    });
    expect(groupResult).toEqual({
      title: "Club meeting",
      body: "Room 3",
      audienceType: "group",
      groupId: 42,
      showUntil: null,
    });

    // Non-group audiences reject a non-null groupId
    for (const audienceType of ["everyone", "all_students", "all_staff"] as const) {
      expectUserError(
        () => validateAnnouncementInput({ title: "Hi", body: "Body", audienceType, groupId: 7 }),
        "errors.invalidSelection",
      );
    }
  });

  it("formats settle keys and shell-aware deep links and parses announcement hashes safely", () => {
    expect(announcementSettleKey(42)).toBe("announcement:42");
    expect(announcementHash(42)).toBe("#announcement-42");
    expect(announcementInboxLink("staff", 42)).toBe("/inbox#announcement-42");
    expect(announcementInboxLink("student", 42)).toBe("/me/inbox#announcement-42");

    expect(parseAnnouncementHash("#announcement-42")).toBe(42);
    expect(parseAnnouncementHash("/inbox#announcement-42")).toBe(42);
    expect(parseAnnouncementHash("/me/inbox#announcement-7")).toBe(7);
    expect(parseAnnouncementHash("#announcement-0")).toBeNull();
    expect(parseAnnouncementHash("#announcement--3")).toBeNull();
    expect(parseAnnouncementHash("#announcement-abc")).toBeNull();
    expect(parseAnnouncementHash("#other-42")).toBeNull();
    expect(parseAnnouncementHash("/inbox")).toBeNull();
    expect(parseAnnouncementHash("")).toBeNull();
  });

  it("validates edit input by trimming title and body and enforcing length bounds", () => {
    expect(
      validateAnnouncementEditInput({
        title: "  Updated quiet hours  \r\n",
        body: "\r\nLine 1\r\nLine 2  \n",
      }),
    ).toEqual({
      title: "Updated quiet hours",
      body: "Line 1\nLine 2",
      showUntil: null,
    });

    const maxResult = validateAnnouncementEditInput({
      title: ` ${"a".repeat(120)} `,
      body: `\n${"b".repeat(4000)}\n`,
    });
    expect(maxResult.title).toHaveLength(120);
    expect(maxResult.body).toHaveLength(4000);

    expectUserError(
      () => validateAnnouncementEditInput({ title: " \t\n ", body: "Valid" }),
      "errors.titleRequired",
    );
    expectUserError(
      () => validateAnnouncementEditInput({ title: "x".repeat(121), body: "Valid" }),
      "announcements.errors.titleTooLong",
      { max: 120 },
    );
    expectUserError(
      () => validateAnnouncementEditInput({ title: "Valid", body: " \r\n " }),
      "announcements.errors.bodyRequired",
    );
    expectUserError(
      () => validateAnnouncementEditInput({ title: "Valid", body: "y".repeat(4001) }),
      "announcements.errors.bodyTooLong",
      { max: 4000 },
    );
  });

  it("detects whether an Announcement was edited after posting", () => {
    expect(
      isAnnouncementEdited({
        createdAt: "2026-11-25T10:00:00.000Z",
        updatedAt: "2026-11-25T10:00:00.000Z",
      }),
    ).toBe(false);

    // Equivalent instants formatted differently are not considered edited.
    expect(
      isAnnouncementEdited({
        createdAt: "2026-11-25T10:00:00+00:00",
        updatedAt: "2026-11-25T10:00:00.000Z",
      }),
    ).toBe(false);

    expect(
      isAnnouncementEdited({
        createdAt: "2026-11-25T10:00:00.000Z",
        updatedAt: "2026-11-25T10:00:01.000Z",
      }),
    ).toBe(true);
  });

  it("validates optional facility-local showUntil dates on create and edit", () => {
    // Blank / null / undefined -> null (indefinite).
    expect(validateAnnouncementShowUntil(undefined, { today: "2026-11-25" })).toBeNull();
    expect(validateAnnouncementShowUntil(null, { today: "2026-11-25" })).toBeNull();
    expect(validateAnnouncementShowUntil("", { today: "2026-11-25" })).toBeNull();
    expect(validateAnnouncementShowUntil("   ", { today: "2026-11-25" })).toBeNull();

    // Today and future dates are accepted.
    expect(validateAnnouncementShowUntil("2026-11-25", { today: "2026-11-25" })).toBe("2026-11-25");
    expect(validateAnnouncementShowUntil("  2026-12-31 ", { today: "2026-11-25" })).toBe("2026-12-31");

    // Malformed or nonexistent calendar dates are rejected.
    expectUserError(
      () => validateAnnouncementShowUntil("2026-02-30", { today: "2026-02-01" }),
      "announcements.errors.showUntilInvalid",
    );
    expectUserError(
      () => validateAnnouncementShowUntil("25.11.2026", { today: "2026-11-25" }),
      "announcements.errors.showUntilInvalid",
    );
    expectUserError(
      () => validateAnnouncementShowUntil("not-a-date", { today: "2026-11-25" }),
      "announcements.errors.showUntilInvalid",
    );

    // Past facility-local dates are rejected.
    expectUserError(
      () => validateAnnouncementShowUntil("2026-11-24", { today: "2026-11-25" }),
      "announcements.errors.showUntilPast",
    );

    // Edit: keeping an unchanged date is allowed, clearing to null/blank is allowed,
    // while changing to a different past date is rejected.
    expect(
      validateAnnouncementEditInput(
        { title: "Notice", body: "Body", showUntil: "2026-11-24" },
        { today: "2026-11-25", unchangedFrom: "2026-11-24" },
      ),
    ).toEqual({
      title: "Notice",
      body: "Body",
      showUntil: "2026-11-24",
    });
    expect(
      validateAnnouncementEditInput(
        { title: "Notice", body: "Body", showUntil: "" },
        { today: "2026-11-25", unchangedFrom: "2026-11-24" },
      ),
    ).toEqual({
      title: "Notice",
      body: "Body",
      showUntil: null,
    });
    expectUserError(
      () =>
        validateAnnouncementEditInput(
          { title: "Notice", body: "Body", showUntil: "2026-11-23" },
          { today: "2026-11-25", unchangedFrom: "2026-11-24" },
        ),
      "announcements.errors.showUntilPast",
    );

    // Create input forwards showUntil validation with injectable `now` in Europe/Berlin.
    expect(
      validateAnnouncementInput(
        {
          title: "Notice",
          body: "Body",
          audienceType: "everyone",
          groupId: null,
          showUntil: "2026-03-29",
        },
        { now: "2026-03-29T21:59:59Z" }, // 23:59:59 CEST in Berlin
      ).showUntil,
    ).toBe("2026-03-29");
    expectUserError(
      () =>
        validateAnnouncementInput(
          {
            title: "Notice",
            body: "Body",
            audienceType: "everyone",
            groupId: null,
            showUntil: "2026-03-29",
          },
          { now: "2026-03-29T22:00:00Z" }, // 00:00:00 CEST on 2026-03-30 in Berlin
        ),
      "announcements.errors.showUntilPast",
    );
  });

  it("evaluates active status across Europe/Berlin midnight and DST transitions", () => {
    expect(isAnnouncementActive(null, { today: "2026-11-25" })).toBe(true);
    expect(isAnnouncementActive("2026-11-25", { today: "2026-11-25" })).toBe(true);
    expect(isAnnouncementActive("2026-11-26", { today: "2026-11-25" })).toBe(true);
    expect(isAnnouncementActive("2026-11-24", { today: "2026-11-25" })).toBe(false);

    // Spring DST day (2026-03-29, CEST UTC+2 after 02:00):
    expect(isAnnouncementActive("2026-03-29", { now: "2026-03-29T21:59:59Z" })).toBe(true);
    expect(isAnnouncementActive("2026-03-29", { now: "2026-03-29T22:00:00Z" })).toBe(false);

    // Autumn DST day (2026-10-25, CET UTC+1 after 03:00):
    expect(isAnnouncementActive("2026-10-25", { now: "2026-10-25T22:59:59Z" })).toBe(true);
    expect(isAnnouncementActive("2026-10-25", { now: "2026-10-25T23:00:00Z" })).toBe(false);
  });
});
