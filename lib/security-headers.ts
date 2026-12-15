/**
 * Response headers sent on every route (wired up in next.config.ts, which runs at build time: a
 * change here needs a rebuild of the image).
 *
 * What the browser actually loads, and so what the Content-Security-Policy allows:
 * - Scripts: same-origin bundles, plus inline scripts: Next's bootstrap and RSC payload scripts and
 *   THEME_SCRIPT (lib/theme.ts). Those need `'unsafe-inline'`. A nonce would force every page to
 *   render dynamically (no static shell, no Partial Prerendering), and the RSC payload scripts
 *   differ per page, so they can't be allowed by hash (listing any hash or nonce would also make
 *   browsers ignore `'unsafe-inline'`). Dev also needs `'unsafe-eval'` for React's debug tooling.
 * - Styles: same-origin CSS (Tailwind, next/font), plus inline `style` attributes rendered on the
 *   server (`--c` colors, widths), hence `'unsafe-inline'`.
 * - Images: same-origin, `data:` (ui-sdk's CSS icons) and `blob:`.
 * - fetch: same-origin only (/api/*, Server Actions, /fonts/*.ttf for the PDF export). The browser
 *   never talks to Supabase: every Supabase call runs on the server. If that changes (the browser
 *   client in utils/supabase/client.ts, realtime), add the Supabase origin, and its `wss:` form for
 *   realtime, to `connect-src`.
 * - Forms: same-origin only. Google sign-in is an ActionForm (a client-side action, never a native
 *   form post): the Server Action answers with a redirect that the router follows as a page
 *   navigation to Supabase, which `form-action` does not govern. A native form whose post redirects
 *   off-site would need that origin added to `form-action`.
 * - Nothing is framed, and nothing may frame the app.
 */

export type Header = { key: string; value: string };

/** 180 days. No includeSubDomains/preload: other subdomains of the domain are not ours to pin. */
const HSTS_MAX_AGE = 60 * 60 * 24 * 180;

/**
 * Browser features the app never uses. Clipboard (copying the duty round) and fullscreen stay
 * allowed; Notifications and Push are not governed by Permissions-Policy. Only list features
 * Chromium recognizes: an unknown one logs a console warning on every page.
 */
const DISABLED_FEATURES = [
  "accelerometer",
  "autoplay",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "serial",
  "usb",
];

export function contentSecurityPolicy({ dev }: { dev: boolean }): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/** The headers for every route. `dev` is `next dev`: it allows eval and leaves out HSTS. */
export function securityHeaders({ dev }: { dev: boolean }): Header[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy({ dev }) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: DISABLED_FEATURES.map((f) => `${f}=()`).join(", ") },
    // Browsers ignore HSTS over plain http (a local `pnpm start`), so only dev leaves it out.
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: `max-age=${HSTS_MAX_AGE}` }]),
  ];
}
