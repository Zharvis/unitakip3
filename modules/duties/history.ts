// How Duties' audit entries read in History (lib/history.ts), contributed through its registry
// entry: Duty plans (published plans and per-Student assignment changes or active-plan Duty type
// retirements — unpublished drafts write nothing to History) and Duty types (Settings catalog).
import {
  joinSummary,
  unknownTable,
  type HistoryDescriber,
  type HistoryFields,
} from "@/lib/history";
import type { I18n } from "@/lib/i18n/core";

type Table = "duty_plans" | "duty_assignments" | "duty_types";

function formatDutyNames(value: unknown, t: I18n["t"]): string {
  if (!Array.isArray(value)) return "—";
  const names = value.filter((item): item is string => typeof item === "string" && item.length > 0);
  return names.length > 0 ? names.join(", ") : t("duties.history.none");
}

const fields = {
  // Duty plans & assignments.
  published_at: {
    label: "duties.history.fields.published_at",
    read: (v, { f }) => f.dateTime(String(v)),
  },
  duty_names: {
    label: "duties.history.fields.duty_names",
    none: "duties.history.none",
    read: (v, { t }) => formatDutyNames(v, t),
  },
  // Duty types catalog.
  name: { label: "duties.history.fields.name" },
  code: { label: "duties.history.fields.code" },
  description: { label: "duties.history.fields.description" },
  position: { label: "duties.history.fields.position" },
  // Not retired is a state of its own, not a missing value.
  retired_at: {
    label: "duties.history.fields.retired_at",
    none: "duties.history.no",
    read: (v, { f }) => f.dateTime(String(v)),
  },
} satisfies HistoryFields;

/**
 * Duty plans are logged under `duty_plans` on publish (title, published_at, coverage counts) and
 * per-Student changes under `duty_assignments` (with numeric `student_id` and preserved Duty type
 * names so History stays readable even if a Duty type is later renamed or retired). Duty types are
 * logged under `duty_types` via the Core `write_audit_log` trigger.
 */
export const history: HistoryDescriber<Table, object> = {
  kinds: {
    dutyPlans: { label: "duties.history.kinds.dutyPlans", tables: ["duty_plans", "duty_assignments"], student: true },
    dutyTypes: { label: "duties.history.kinds.dutyTypes", tables: ["duty_types"] },
  },
  fields,

  subject(table, data) {
    switch (table) {
      case "duty_assignments":
        return { type: "student", id: Number(data.student_id) };
      case "duty_plans":
      case "duty_types":
        return null;
      default:
        return unknownTable(table);
    }
  },

  summary(table, data, { t, f }, names) {
    switch (table) {
      case "duty_plans": {
        const title = typeof data.title === "string" && data.title ? data.title : null;
        const label = title ?? (data.published_at ? f.dateTime(String(data.published_at)) : null);
        const covered = typeof data.covered_duty_type_count === "number" ? data.covered_duty_type_count : null;
        const unassigned = typeof data.unassigned_duty_type_count === "number" ? data.unassigned_duty_type_count : null;
        const students = typeof data.assigned_student_count === "number" ? data.assigned_student_count : null;
        return joinSummary([
          label,
          covered !== null && t("duties.history.planCovered", { count: covered }),
          unassigned !== null && unassigned > 0 && t("duties.history.planUnassigned", { count: unassigned }),
          students !== null && t("duties.history.planStudents", { count: students }),
        ]);
      }
      case "duty_assignments": {
        const rawNames = Array.isArray(data.duty_names)
          ? data.duty_names
          : typeof data.duty_type_name === "string"
            ? [data.duty_type_name]
            : [];
        const planTitle = typeof data.duty_plan_title === "string" && data.duty_plan_title ? data.duty_plan_title : null;
        return joinSummary([
          names.student(Number(data.student_id)),
          formatDutyNames(rawNames, t),
          planTitle,
          data.reason === "duty_type_retired" && t("duties.history.dutyTypeRetired"),
        ]);
      }
      case "duty_types": {
        const code = typeof data.code === "string" && data.code ? data.code : null;
        const label = code ? `[${code}] ${String(data.name)}` : String(data.name);
        return joinSummary([label, data.retired_at != null && t("duties.history.retired")]);
      }
      default:
        return unknownTable(table);
    }
  },

  tableLabel({ t }, table) {
    return t(`duties.history.tables.${table}`);
  },
};
