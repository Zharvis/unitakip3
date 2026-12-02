// The optional name of an Archived plan (see docs/CONTEXT.md, "Archived plan") and how one reads
// when shown. Client-safe: the plan editor's inputs and the server's checks share these rules,
// and so does the database (the `group_plan_archives.name` check and the archive/activate RPCs):
// trimmed of spaces, tabs and line breaks (`btrim(name, E' \t\r\n')`), blank means none, and at
// most ARCHIVE_NAME_MAX characters counted like Postgres `char_length` (code points).

import { UserError } from "@/lib/action";
import type { I18n } from "@/lib/i18n/core";

/** Maximum length of an Archived plan's name, in characters (code points). */
export const ARCHIVE_NAME_MAX = 120;

const EDGE_WHITESPACE = /^[ \t\r\n]+|[ \t\r\n]+$/g;

/** A name from untrusted input: trimmed, blank → null. Throws a UserError when too long. */
export function parseArchiveName(name: unknown): string | null {
  if (name === undefined || name === null) return null;
  if (typeof name !== "string") throw new UserError("errors.invalidSelection");
  const trimmed = name.replace(EDGE_WHITESPACE, "");
  if (trimmed === "") return null;
  if ([...trimmed].length > ARCHIVE_NAME_MAX) {
    throw new UserError("errors.archiveNameTooLong", { max: ARCHIVE_NAME_MAX });
  }
  return trimmed;
}

/** How an Archived plan reads: its name, or the date it was archived when unnamed. */
export function archiveLabel(
  archive: { name: string | null; archived_at: string },
  f: Pick<I18n["f"], "date">,
): string {
  return archive.name ?? f.date(archive.archived_at);
}
