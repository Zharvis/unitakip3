import type { Message, MessageKey, MessageValues } from "@/lib/i18n/core";
import { logErrorReport } from "@/lib/report-error";

// Shared shape for Server Action results consumed by <ActionForm>. Errors are message ids that
// the client translates: Server Actions don't know the page's locale. `notice` is an optional
// success message (e.g. "Added 12 students").
export type ActionState = { error?: Message; notice?: Message; ok?: boolean } | null;

/** An error meant for the user. Thrown inside runAction(), it reaches the form as a translated message. */
export class UserError extends Error {
  constructor(
    readonly key: MessageKey,
    readonly values?: MessageValues,
  ) {
    super(key);
  }
}

/**
 * Reports an error the user can't act on: a bug, a database error no module maps, a network
 * failure. Written to the server log as one line, like every unexpected server error (see
 * lib/report-error.ts); the user sees errors.generic, so this line has no digest.
 */
export function reportError(error: unknown) {
  logErrorReport(error, { source: "action" });
}

/**
 * Turns a thrown error into a client-translatable Message. A UserError keeps its message; anything
 * else is reported and reaches the user only as errors.generic, never as its own text (that may
 * name tables, columns or constraints, and isn't translated).
 */
export function errorToMessage(e: unknown): Message {
  if (e instanceof UserError) return { key: e.key, values: e.values };
  reportError(e);
  return { key: "errors.generic" };
}

/**
 * Wraps a non-form Server Action body: returns the result (or `{}` for void) on success, lets
 * Next.js `redirect()`/`notFound()` errors propagate, and turns any other error into `{ error }`.
 */
export async function guardAction(fn: () => Promise<void>): Promise<{ error?: Message }>;
export async function guardAction<T extends Record<string, unknown>>(
  fn: () => Promise<T>,
): Promise<Partial<T> & { error?: Message }>;
export async function guardAction<T extends Record<string, unknown>>(
  fn: () => Promise<T | void>,
): Promise<(Partial<T> & { error?: Message }) | { error?: Message }> {
  try {
    const result = await fn();
    return (result ?? {}) as Partial<T> & { error?: Message };
  } catch (e) {
    // Let Next.js redirect()/notFound() errors propagate.
    if (e && typeof e === "object" && "digest" in e) throw e;
    return { error: errorToMessage(e) };
  }
}

/** Wraps a Server Action body: turns thrown errors / Supabase errors into a form message. */
export async function runAction(fn: () => Promise<void>): Promise<ActionState> {
  return guardAction(async () => {
    await fn();
    return { ok: true };
  });
}

/** What a Supabase query resolves to, as far as `check` cares. */
export type SupabaseResult = { data: unknown; error: { message: string; code?: string } | null };

/**
 * Throws when a Supabase call failed; on success `data` is non-null. The SQLSTATEs every module
 * reads the same way become UserErrors; anything else an Error for the server's log (the Supabase
 * error, with its code and details, as the cause), which the user sees as errors.generic.
 */
export function check<T extends SupabaseResult>(res: T): T & { data: NonNullable<T["data"]>; error: null } {
  if (res.error) {
    const { code, message } = res.error;
    if (code === "23505") throw new UserError("errors.exists");
    if (code === "23503") throw new UserError("errors.inUse");
    if (code === "42501") throw new UserError("errors.forbidden");
    throw new Error(message, { cause: res.error });
  }
  return res as T & { data: NonNullable<T["data"]>; error: null };
}

/**
 * Throws the UserError that `errors` maps the error's SQLSTATE to, or whatever check() makes of
 * it. For modules that turn a database function's error contract into user-facing errors.
 */
export function throwFor(error: { message: string; code?: string } | null, errors: Record<string, UserError["key"]>) {
  const key = error?.code ? errors[error.code] : undefined;
  if (key) throw new UserError(key);
  check({ data: null, error });
}

export function str(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

export function optStr(form: FormData, key: string) {
  const v = str(form, key);
  return v === "" ? null : v;
}

const PUBLIC_ID = /^[0-9a-hjkmnp-tv-z]{6}$/;

/** Parses an opaque 6-character lowercase Crockford Base32 public_id from a route or query param; null if malformed. */
export function parsePublicId(value: unknown): string | null {
  return typeof value === "string" && PUBLIC_ID.test(value) ? value : null;
}

/** Parses a row id (a positive integer) from a route param or form value; null if malformed. */
export function parseId(value: unknown): number | null {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

/** A row id passed as a Server Action argument (untrusted): a positive integer. */
export function idArg(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new UserError("errors.invalidSelection");
  return value;
}

/**
 * A timestamp passed as a Server Action argument (untrusted), such as the `updatedAt` a page loaded
 * for an optimistic-concurrency check. Returned unchanged (never round-tripped through Date, which
 * would drop microseconds).
 */
export function timestampArg(value: unknown): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new UserError("errors.invalidSelection");
  return value;
}

/** A required id form field. */
export function idField(form: FormData, key: string) {
  const id = parseId(str(form, key));
  if (id === null) throw new UserError("errors.invalidSelection");
  return id;
}

/** An optional id form field: empty means null. */
export function optIdField(form: FormData, key: string) {
  return str(form, key) === "" ? null : idField(form, key);
}
