import { headers } from "next/headers";

/**
 * The origin the browser used to reach the app, for building absolute redirect URLs.
 * Don't use `request.url` for this: the standalone server (Dockerfile) builds it from the address
 * it listens on, so it comes back as http://0.0.0.0:3000 instead of the public domain.
 * Behind a reverse proxy this trusts X-Forwarded-Host/-Proto, so the proxy must set them.
 */
export async function publicOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  if (origin && origin !== "null") return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
