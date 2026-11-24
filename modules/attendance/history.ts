// How Attendance's audit entries read in History (lib/history.ts), contributed through its
// registry entry. For now its one kind is the Roll call lists: changes to the titles and marks.
import { joinSummary, unknownTable, type HistoryDescriber, type HistoryFields } from "@/lib/history";

type Table = "roll_call_titles" | "roll_call_marks";

const fields = {
  name: { label: "attendance.history.fields.name" },
  color: { label: "attendance.history.fields.color" },
  position: { label: "attendance.history.fields.position" },
  // Not retired is a state of its own, not a missing value.
  retired_at: { label: "attendance.history.fields.retired_at", none: "attendance.history.no", read: (v, { f }) => f.dateTime(String(v)) },
} satisfies HistoryFields;

/** Titles and marks are logged under their own tables, the whole row each time. */
export const history: HistoryDescriber<Table> = {
  kinds: {
    rollCallLists: { label: "attendance.history.kinds.rollCallLists", tables: ["roll_call_titles", "roll_call_marks"] },
  },
  fields,

  subject(table) {
    switch (table) {
      case "roll_call_titles":
      case "roll_call_marks":
        return null;
      default:
        return unknownTable(table);
    }
  },

  summary(table, data, { t }) {
    switch (table) {
      case "roll_call_titles":
      case "roll_call_marks":
        return joinSummary([String(data.name), data.retired_at != null && t("attendance.history.retired")]);
      default:
        return unknownTable(table);
    }
  },

  tableLabel({ t }, table) {
    return t(`attendance.history.tables.${table}`);
  },
};
