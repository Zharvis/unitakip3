import type { Message } from "@/lib/i18n/core";

/**
 * Calls a Server Action from client code (a tap, or a form submit). A call that never gets an answer (no
 * connection, the server unreachable) rejects; awaited inside a transition, that rejection reaches
 * the page's error boundary and replaces the whole page. Here it becomes `errors.unsaved` instead,
 * which the caller shows like any other action error, so the page and its other changes stay.
 * Next.js navigation errors (redirect, notFound) keep propagating.
 */
export async function callAction<T extends { error?: Message } | null>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    // Every action result may carry an error, and this one carries nothing else.
    return { error: { key: "errors.unsaved" } } as T;
  }
}
