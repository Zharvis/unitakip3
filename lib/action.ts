// Shared shape for Server Action results consumed by <ActionForm>.
export type ActionState = { error?: string; ok?: boolean } | null;

/** Wraps a Server Action body: turns thrown errors / Supabase errors into a form message. */
export async function runAction(fn: () => Promise<void>): Promise<ActionState> {
  try {
    await fn();
    return { ok: true };
  } catch (e) {
    // Let Next.js redirect()/notFound() errors propagate.
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

type SupabaseResult = { data: unknown; error: { message: string; code?: string } | null };

/** Throws a readable error when a Supabase call failed; on success `data` is non-null. */
export function check<T extends SupabaseResult>(res: T): T & { data: NonNullable<T["data"]>; error: null } {
  if (res.error) {
    const { code, message } = res.error;
    if (code === "23505") throw new Error("This already exists.");
    if (code === "23503") throw new Error("This is still in use and can't be removed.");
    if (code === "42501") throw new Error("You don't have permission to do this.");
    throw new Error(message);
  }
  return res as T & { data: NonNullable<T["data"]>; error: null };
}

export function str(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

export function optStr(form: FormData, key: string) {
  const v = str(form, key);
  return v === "" ? null : v;
}

/** Parses a row id (a positive integer) from a route param or form value; null if malformed. */
export function parseId(value: unknown): number | null {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

/** A required id form field. */
export function idField(form: FormData, key: string) {
  const id = parseId(str(form, key));
  if (id === null) throw new Error("Invalid or missing selection.");
  return id;
}

/** An optional id form field: empty means null. */
export function optIdField(form: FormData, key: string) {
  return str(form, key) === "" ? null : idField(form, key);
}
