import { UserError } from "@/lib/action";

/**
 * What saving a membership section (the student page's Groups or Clubs) changes. Only the `offered`
 * ids (the section's own kind) are touched: memberships outside them stay, and checking an id the
 * section doesn't offer is rejected.
 */
export function membershipChange({
  offered,
  have,
  wanted,
}: {
  offered: number[];
  have: number[];
  wanted: number[];
}): { add: number[]; remove: number[] } {
  const inSection = new Set(offered);
  const want = new Set(wanted);
  for (const id of want) if (!inSection.has(id)) throw new UserError("errors.invalidGroup");
  const current = new Set(have.filter((id) => inSection.has(id)));
  return {
    add: [...want].filter((id) => !current.has(id)),
    remove: [...current].filter((id) => !want.has(id)),
  };
}
