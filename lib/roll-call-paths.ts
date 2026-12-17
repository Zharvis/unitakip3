/**
 * Roll call pages have one URL in both shells (ADR 0008): `/attendance` (the list),
 * `/attendance/new` and `/attendance/<public id>`. Staff get the pages in `(staff)` at those URLs; for
 * everyone else the proxy serves them from the Roll call taker's copies in `(student)` under
 * TAKER_PREFIX, so each lives in its own shell's layout and the shell stays mounted on navigation.
 * Pure, so the proxy and the client's useAppPath share it.
 */
const PUBLIC_PREFIX = "/attendance";
const TAKER_PREFIX = "/me/attendance/roll-calls";

/** `/attendance`, `/attendance/new` or `/attendance/<public id>` (see parsePublicId); a trailing slash is allowed. */
const ROLL_CALL_PATH = /^\/attendance(\/new|\/[0-9a-hjkmnp-tv-z]{6})?\/?$/;

/** The Roll call taker's copy of a Roll call page's URL, or null when `pathname` isn't one. */
export function takerRollCallPath(pathname: string): string | null {
  const match = ROLL_CALL_PATH.exec(pathname);
  return match ? `${TAKER_PREFIX}${match[1] ?? ""}` : null;
}

/** The public URL of a Roll call taker's copy (`/me/attendance/roll-calls/x` -> `/attendance/x`); any other path as is. */
export function publicRollCallPath(path: string): string {
  if (path !== TAKER_PREFIX && !path.startsWith(`${TAKER_PREFIX}/`)) return path;
  return `${PUBLIC_PREFIX}${path.slice(TAKER_PREFIX.length)}`;
}
