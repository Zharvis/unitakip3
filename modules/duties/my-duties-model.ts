// Pure types and helpers for the Student Home Duties tile (Spec #134, Ticket #138).
export type DutyPartner = {
  firstName: string;
  lastName: string;
};

export type MyDuty = {
  dutyTypeId: number;
  dutyName: string;
  dutyDescription: string | null;
  dutyPosition: number;
  planId: number;
  planTitle: string | null;
  publishedAt: string | null;
  partners: readonly DutyPartner[];
};

/**
 * Extracts strictly `{ firstName, lastName }` pairs from the JSONB `partners` array returned by
 * `my_duties()`, dropping malformed entries and any unexpected keys.
 */
export function parsePartners(raw: unknown): DutyPartner[] {
  if (!Array.isArray(raw)) return [];
  const out: DutyPartner[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.first_name === "string" && typeof record.last_name === "string") {
      out.push({ firstName: record.first_name, lastName: record.last_name });
    }
  }
  return out;
}
