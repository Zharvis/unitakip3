// How a Field's error message looks, shared by `FieldError` (field.tsx) and `FieldRequiredError`
// (field-required-error.tsx). A plain module: a constant exported from the "use client" file would
// be a client reference, not a string, where a Server Component renders `FieldError`.
export const FIELD_ERROR_CLASS = "text-xs font-semibold text-danger";
