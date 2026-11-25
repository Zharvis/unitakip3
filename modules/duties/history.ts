// How Duties' audit entries read in History (lib/history.ts), contributed through its registry
// entry. Ticket #135 claims `duty_types`; Ticket #141 adds `duty_plans` and `duty_assignments`.
import {
  joinSummary,
  unknownTable,
  type HistoryDescriber,
  type HistoryFields,
} from "@/lib/history";

type Table = "duty_types";

const fields = {
  name: { label: "duties.history.fields.name" },
  description: { label: "duties.history.fields.description" },
  position: { label: "duties.history.fields.position" },
  // Not retired is a state of its own, not a missing value.
  retired_at: {
    label: "duties.history.fields.retired_at",
    none: "duties.history.no",
    read: (v, { f }) => f.dateTime(String(v)),
  },
} satisfies HistoryFields;

export const history: HistoryDescriber<Table, object> = {
  kinds: {
    dutyTypes: { label: "duties.history.kinds.dutyTypes", tables: ["duty_types"] },
  },
  fields,

  subject(table) {
    switch (table) {
      case "duty_types":
        return null;
      default:
        return unknownTable(table);
    }
  },

  summary(table, data, { t }) {
    switch (table) {
      case "duty_types":
        return joinSummary([String(data.name), data.retired_at != null && t("duties.history.retired")]);
      default:
        return unknownTable(table);
    }
  },

  tableLabel({ t }, table) {
    return t(`duties.history.tables.${table}`);
  },
};
