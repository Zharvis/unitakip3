// How Duties' audit entries read in History (lib/history.ts), contributed through its registry
// entry: Duty plans (published plans and per-Student assignment changes or active-plan Duty type
// retirements — unpublished drafts write nothing to History) and Duty types / Duty areas (Settings
// catalog).
import { check } from "@/lib/action";
import {
  joinSummary,
  lookupOr,
  mentionedIds,
  unknownTable,
  type HistoryDescriber,
  type HistoryFields,
  type Lookup,
} from "@/lib/history";
import type { I18n } from "@/lib/i18n/core";

type Table = "duty_plans" | "duty_assignments" | "duty_types" | "duty_areas";

type Names = { dutyArea: Lookup };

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
  // Duty types & Duty areas catalog.
  name: { label: "duties.history.fields.name" },
  code: { label: "duties.history.fields.code" },
  area_id: {
    label: "duties.history.fields.area_id",
    read: (v, _, names) => names.dutyArea(Number(v)),
  },
  description: { label: "duties.history.fields.description" },
  position: { label: "duties.history.fields.position" },
  // Not retired is a state of its own, not a missing value.
  retired_at: {
    label: "duties.history.fields.retired_at",
    none: "duties.history.no",
    read: (v, { f }) => f.dateTime(String(v)),
  },
} satisfies HistoryFields<Names>;

/**
 * Badge labels for the Duty plan commands that mark their History entries with a `reason`
 * (`log_duty_plan_change(..., p_reason)`); a publish carries none and reads as a plain insert/update.
 */
const REASON_LABELS = {
  past_round_recorded: "duties.history.actions.pastRoundRecorded",
  published_plan_edited: "duties.history.actions.edited",
} as const;

function isLabelledReason(value: unknown): value is keyof typeof REASON_LABELS {
  return typeof value === "string" && Object.hasOwn(REASON_LABELS, value);
}

/**
 * Duty plans are logged under `duty_plans` on publish (title, published_at, coverage counts) and
 * per-Student changes under `duty_assignments` (with numeric `student_id` and preserved Duty type
 * names so History stays readable even if a Duty type is later renamed or retired). Deleting an
 * archived plan logs a `duty_plans` "deleted" entry with a snapshot of its title, publish time and
 * assignments, plus a `duty_assignments` removal (reason `duty_plan_deleted`) per Student on it. Each
 * `duty_assignments` entry names its round by `duty_plan_title`, or by `duty_plan_published_at` when
 * the round is untitled.
 * Editing a published plan logs a `duty_plans` update (old and new title and publish time) and one
 * `duty_assignments` entry per changed Student, all labelled "edited". Duty areas and
 * Duty types are logged under `duty_areas` and `duty_types` via the Core `write_audit_log` trigger.
 */
export const history: HistoryDescriber<Table, Names> = {
  kinds: {
    dutyPlans: { label: "duties.history.kinds.dutyPlans", tables: ["duty_plans", "duty_assignments"], student: true },
    dutyTypes: { label: "duties.history.kinds.dutyTypes", tables: ["duty_types", "duty_areas"] },
  },
  fields,

  async names(supabase, entries, i18n) {
    const areaIds = mentionedIds(entries, ["area_id"]);
    const map = new Map<number, { name: string }>();

    // Recover names of recently deleted Duty areas from their audit snapshots when visible in the feed.
    for (const entry of entries) {
      if (entry.table !== "duty_areas") continue;
      const snap = entry.after ?? entry.before;
      if (typeof snap?.id === "number" && typeof snap?.name === "string" && !map.has(snap.id)) {
        map.set(snap.id, { name: snap.name });
      }
    }

    if (areaIds.length > 0) {
      const { data: liveAreas } = check(
        await supabase.from("duty_areas").select("id, name").in("id", areaIds),
      );
      for (const area of liveAreas) {
        map.set(area.id, { name: area.name });
      }
    }

    return { dutyArea: lookupOr(map, i18n) };
  },

  subject(table, data) {
    switch (table) {
      case "duty_assignments":
        return { type: "student", id: Number(data.student_id) };
      case "duty_plans":
      case "duty_types":
      case "duty_areas":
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
        // The round, by title or (untitled) by its publish time.
        const planLabel =
          typeof data.duty_plan_title === "string" && data.duty_plan_title
            ? data.duty_plan_title
            : typeof data.duty_plan_published_at === "string" && data.duty_plan_published_at
              ? f.dateTime(data.duty_plan_published_at)
              : null;
        return joinSummary([
          names.student(Number(data.student_id)),
          formatDutyNames(rawNames, t),
          planLabel,
          data.reason === "duty_type_retired" && t("duties.history.dutyTypeRetired"),
          data.reason === "duty_plan_deleted" && t("duties.history.dutyPlanDeleted"),
        ]);
      }
      case "duty_types": {
        const code = typeof data.code === "string" && data.code ? data.code : null;
        const label = code ? `[${code}] ${String(data.name)}` : String(data.name);
        return joinSummary([label, data.retired_at != null && t("duties.history.retired")]);
      }
      case "duty_areas":
        return String(data.name);
      default:
        return unknownTable(table);
    }
  },

  tableLabel({ t }, table) {
    return t(`duties.history.tables.${table}`);
  },

  actionLabel({ t }, entry) {
    // A deleted Duty plan is gone for good (ADR 0014), not "removed" like an assignment.
    if (entry.table === "duty_plans" && entry.action === "delete") return t("duties.history.actions.deleted");
    if (entry.table !== "duty_plans" && entry.table !== "duty_assignments") return null;
    const reason = (entry.after ?? entry.before)?.reason;
    return isLabelledReason(reason) ? t(REASON_LABELS[reason]) : null;
  },
};
