// Mechanical boundary checks for SQL migrations and Core SQL tests (docs/module-conventions.md,
// ADR 0004). Parallel to `scripts/sql-test-files.mjs` and `eslint.config.test.ts`.

/** Migrations prior to this timestamp are historical and untouched. */
export const MIGRATION_CUTOVER = "20270203000000";

/** SQL tables and views owned by each Module under `modules/<id>/`. */
export const MODULE_TABLES = {
  attendance: [
    "roll_calls",
    "roll_call_students",
    "roll_call_titles",
    "roll_call_marks",
    "roll_call_mark_locations",
    "attendance_settings",
    "roll_call_summaries",
  ],
  duties: ["duty_plans", "duty_assignments", "duty_types", "duty_areas"],
  schedules: [
    "locations",
    "student_schedule_entries",
    "group_schedule_entries",
    "student_exceptions",
    "uni_plan_submissions",
    "uni_plan_submission_entries",
    "holiday_periods",
    "schedules_settings",
    "group_plan_archives",
    "group_plan_archive_entries",
    "student_uni_plan_changes",
  ],
};

/** SQL tables owned by the Core. */
export const CORE_TABLES = [
  "facilities",
  "facility_join_attempts",
  "profiles",
  "students",
  "groups",
  "group_members",
  "app_settings",
  "notifications",
  "notification_preferences",
  "push_subscriptions",
  "scheduled_notifications",
  "announcements",
  "announcement_dismissals",
  "cycles",
  "role_grants",
];

/** Pre-existing Core SQL tests allowed to reference specific Module tables. */
export const CORE_TEST_ALLOWLIST = {
  "clubs.test.sql": new Set(["group_schedule_entries"]),
};

const CORE_TABLE_SET = new Set(CORE_TABLES);
const TABLE_TO_MODULE = new Map(
  Object.entries(MODULE_TABLES).flatMap(([mod, tables]) => tables.map((table) => [table, mod])),
);

/**
 * Strips SQL `--` line comments, `/* ... * /` block comments, dollar-quoted strings
 * (`$$...$$`, `$tag$...$tag$`), and single-quoted literals (`'...'` with `''` escapes).
 *
 * @param {string} sql
 * @returns {string}
 */
export function stripSqlCommentsAndStrings(sql) {
  let out = "";
  let i = 0;
  const n = sql.length;

  while (i < n) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment: `-- ...`
    if (ch === "-" && next === "-") {
      const end = sql.indexOf("\n", i + 2);
      if (end === -1) break;
      out += "\n";
      i = end + 1;
      continue;
    }

    // Block comment: `/* ... */` (supports nesting per Postgres)
    if (ch === "/" && next === "*") {
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      out += " ";
      continue;
    }

    // Dollar-quoted string: `$tag$...$tag$`
    if (ch === "$") {
      const tagMatch = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(i));
      if (tagMatch) {
        const tag = tagMatch[0];
        const end = sql.indexOf(tag, i + tag.length);
        out += " ";
        i = end === -1 ? n : end + tag.length;
        continue;
      }
    }

    // Single-quoted literal: `'...'` (with `''` escapes)
    if (ch === "'") {
      i++;
      while (i < n) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      out += " ";
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

const DDL_TARGET_RE =
  /\b(?:alter\s+table(?:\s+if\s+exists)?(?:\s+only)?|create\s+(?:or\s+replace\s+)?(?:(?:temp|temporary)\s+)?(?:table|view)(?:\s+if\s+not\s+exists)?|drop\s+(?:table|view)(?:\s+if\s+exists)?|on(?:\s+only)?)\s+(?:public\.)?([a-z_][a-z0-9_]*)\b/gi;

const QUERY_TARGET_RE = /\b(?:from|join|into|update|table)(?:\s+only)?\s+(?:public\.)?([a-z_][a-z0-9_]*)\b/gi;

function collectMatches(sql, pattern) {
  const cleaned = stripSqlCommentsAndStrings(sql);
  const targets = new Set();
  for (const match of cleaned.matchAll(pattern)) {
    targets.add(match[1].toLowerCase());
  }
  return [...targets];
}

/**
 * Extracts table/view identifiers targeted by DDL statements outside comments and strings.
 *
 * @param {string} sql
 * @returns {string[]}
 */
export function extractMigrationDdlTargets(sql) {
  return collectMatches(sql, DDL_TARGET_RE);
}

/**
 * Extracts table/view identifiers queried or modified via `from`/`join`/`into`/`update`/`table`.
 *
 * @param {string} sql
 * @returns {string[]}
 */
export function extractSqlQueryTargets(sql) {
  return collectMatches(sql, QUERY_TARGET_RE);
}

/**
 * Checks a migration filename and SQL body against Module naming and ownership rules.
 *
 * @param {string} filename
 * @param {string} sql
 * @param {readonly string[]} [moduleIds]
 * @returns {string[]}
 */
export function checkMigrationBoundary(filename, sql, moduleIds = Object.keys(MODULE_TABLES)) {
  const tsMatch = /^(\d{14})_/.exec(filename);
  if (!tsMatch || tsMatch[1] < MIGRATION_CUTOVER) return [];

  const escapedIds = moduleIds.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const ownerMatch = escapedIds.length > 0 ? new RegExp(`^\\d{14}_(${escapedIds.join("|")})_`).exec(filename) : null;
  const owner = ownerMatch ? ownerMatch[1] : null;

  const violations = [];
  for (const target of extractMigrationDdlTargets(sql)) {
    const tableOwner = TABLE_TO_MODULE.get(target);
    if (owner === null) {
      if (tableOwner) {
        violations.push(`${filename}: Core migration modifies ${tableOwner} table/view "${target}" without "${owner ?? `${tableOwner}_`}" prefix`);
      }
    } else if (CORE_TABLE_SET.has(target)) {
      violations.push(`${filename}: ${owner} migration modifies Core table "${target}"`);
    } else if (tableOwner && tableOwner !== owner) {
      violations.push(`${filename}: ${owner} migration modifies ${tableOwner} table/view "${target}"`);
    }
  }
  return violations;
}

/**
 * Checks a top-level Core SQL test (`supabase/tests/*.test.sql`) for unallowlisted Module table references.
 *
 * @param {string} filename
 * @param {string} sql
 * @returns {string[]}
 */
export function checkCoreSqlTestBoundary(filename, sql) {
  const allowed = CORE_TEST_ALLOWLIST[filename];
  const violations = [];
  for (const target of extractSqlQueryTargets(sql)) {
    const tableOwner = TABLE_TO_MODULE.get(target);
    if (tableOwner && !allowed?.has(target)) {
      violations.push(`${filename}: Core SQL test references ${tableOwner} table/view "${target}" (move to supabase/tests/${tableOwner}/)`);
    }
  }
  return violations;
}
