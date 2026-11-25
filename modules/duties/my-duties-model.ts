// Pure types and formatting helpers for Student My duties (Spec #134, Ticket #138).
import type { I18n } from "@/lib/i18n/core";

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

/**
 * Formats active co-assigned partner names via `common.fullName`, sorted locale-aware via
 * `common.sortName` + `i18n.f.compare`. Returns an empty array when assigned solo.
 */
export function formatPartnerNames(
  partners: readonly DutyPartner[],
  i18n: Pick<I18n, "t" | "f">,
): string[] {
  if (partners.length === 0) return [];
  const { t, f } = i18n;
  return [...partners]
    .sort((a, b) =>
      f.compare(
        t("common.sortName", { first: a.firstName, last: a.lastName }),
        t("common.sortName", { first: b.firstName, last: b.lastName }),
      ),
    )
    .map((p) => t("common.fullName", { first: p.firstName, last: p.lastName }));
}
