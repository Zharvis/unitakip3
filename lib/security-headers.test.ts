import { describe, expect, it } from "vitest";
import { securityHeaders } from "./security-headers";

const PERMISSIONS =
  "accelerometer=(), autoplay=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), " +
  "magnetometer=(), microphone=(), midi=(), payment=(), serial=(), usb=()";

const csp = (scriptSrc: string) =>
  `default-src 'self'; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; ` +
  "font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

const COMMON = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: PERMISSIONS },
];

describe("securityHeaders", () => {
  it("sends the full set, HSTS included, in a production build", () => {
    expect(securityHeaders({ dev: false })).toEqual([
      { key: "Content-Security-Policy", value: csp("'self' 'unsafe-inline'") },
      ...COMMON,
      { key: "Strict-Transport-Security", value: "max-age=15552000" },
    ]);
  });

  it("allows eval and leaves out HSTS in dev", () => {
    expect(securityHeaders({ dev: true })).toEqual([
      { key: "Content-Security-Policy", value: csp("'self' 'unsafe-inline' 'unsafe-eval'") },
      ...COMMON,
    ]);
  });
});
