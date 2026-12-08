import { describe, expect, it } from "vitest";
import { verifyCronSecret } from "./notifications-cron";

const SECRET = "super-secret-token";

describe("verifyCronSecret", () => {
  it.each([
    ["Bearer super-secret-token", SECRET, true],
    ["bearer super-secret-token", SECRET, true],
    [null, SECRET, false],
    ["Basic super-secret-token", SECRET, false],
    ["Bearer super-secret-tokeX", SECRET, false],
    ["Bearer anything", undefined, false],
    ["Bearer anything", "   ", false],
  ])("checks %j against the secret %j as %s", (header, secret, ok) => {
    expect(verifyCronSecret(header, secret)).toBe(ok);
  });
});
