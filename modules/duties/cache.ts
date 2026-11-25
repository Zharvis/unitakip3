// Cache tags owned by the Duties Module (ADR 0003): prefixed `duties:*` and invalidated
// exclusively by Duties Server Actions.
export const DUTIES_TAGS = {
  types: "duties:types",
  plans: "duties:plans",
} as const;
