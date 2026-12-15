import type { Instrumentation } from "next";
import { logErrorReport } from "@/lib/report-error";

/**
 * Every error Next.js catches on the server (Server Components, Route Handlers, Server Actions that
 * throw) is written to the container log as one JSON line with the digest the error page shows
 * the user (see lib/report-error.ts). Only the method, the path without its query string and
 * Next's route context are taken from the request: never its headers.
 *
 * Proxy errors are skipped: proxy.ts reports its own, as this Next.js version doesn't pass a
 * Node.js proxy's errors here.
 *
 * Next.js also logs each error itself (a multi-line "⨯ Error: …" with the same digest); that
 * output isn't configurable, so it stays.
 */
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  if (context.routeType === "proxy") return;
  logErrorReport(error, { source: "request", method: request.method, path: request.path, next: context });
};
