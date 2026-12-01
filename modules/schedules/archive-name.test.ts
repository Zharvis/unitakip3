import { describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import { createI18n } from "@/lib/i18n/core";
import { localeSettings } from "@/lib/i18n/config";
import en from "@/locales/en/messages.json";
import { ARCHIVE_NAME_MAX, archiveLabel, parseArchiveName } from "@/modules/schedules/archive-name";

/** The message key of the UserError that `fn` throws. */
function errorKey(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    if (e instanceof UserError) return e.key;
    throw e;
  }
  throw new Error("expected a UserError");
}

describe("parseArchiveName", () => {
  it("is null when absent or blank", () => {
    expect(parseArchiveName(undefined)).toBeNull();
    expect(parseArchiveName(null)).toBeNull();
    expect(parseArchiveName("")).toBeNull();
    expect(parseArchiveName(" \t\r\n ")).toBeNull();
  });

  it("trims spaces, tabs and line breaks like the database's btrim(name, E' \\t\\r\\n')", () => {
    expect(parseArchiveName("  Winter  ")).toBe("Winter");
    expect(parseArchiveName("\tWinter\r\n")).toBe("Winter");
  });

  it("keeps other whitespace, which the database keeps too", () => {
    expect(parseArchiveName(" Winter ")).toBe(" Winter ");
  });

  it("counts characters (code points) like Postgres char_length, not UTF-16 units", () => {
    const emoji = "🌲".repeat(ARCHIVE_NAME_MAX);
    expect(emoji.length).toBe(2 * ARCHIVE_NAME_MAX);
    expect(parseArchiveName(emoji)).toBe(emoji);
    expect(errorKey(() => parseArchiveName("🌲".repeat(ARCHIVE_NAME_MAX + 1)))).toBe("errors.archiveNameTooLong");
  });

  it("allows exactly the maximum after trimming and rejects one more", () => {
    expect(parseArchiveName(` ${"a".repeat(ARCHIVE_NAME_MAX)} `)).toBe("a".repeat(ARCHIVE_NAME_MAX));
    expect(errorKey(() => parseArchiveName("a".repeat(ARCHIVE_NAME_MAX + 1)))).toBe("errors.archiveNameTooLong");
  });

  it("rejects anything but a string", () => {
    expect(errorKey(() => parseArchiveName(42))).toBe("errors.invalidSelection");
  });
});

describe("archiveLabel", () => {
  const { f } = createI18n({ ...localeSettings("en"), dateFormat: "DD.MM.YYYY" }, en);

  it("is the name when set, else the archive date", () => {
    expect(archiveLabel({ name: "Winter", archived_at: "2026-11-17T10:00:00Z" }, f)).toBe("Winter");
    expect(archiveLabel({ name: null, archived_at: "2026-11-17T10:00:00Z" }, f)).toBe("17.11.2026");
  });
});
