import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatDevEnv, formatTestEnv, parseSupabaseStatus, writeEnvFile } from "./dev-setup.mjs";

const SAMPLE_JSON = JSON.stringify({
  API_URL: "http://127.0.0.1:54321",
  DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
  PUBLISHABLE_KEY: "sb_publishable_demo",
  SECRET_KEY: "sb_secret_demo",
  linked_project_ref: "abc123",
});

describe("scripts/dev-setup", () => {
  describe("parseSupabaseStatus", () => {
    it("extracts local endpoints, keys, and linked project ref even with surrounding CLI text", () => {
      const stdout = [
        "Stopped services: [supabase_imgproxy_unitakip3]",
        SAMPLE_JSON,
        "A new version of Supabase CLI is available",
      ].join("\n");

      expect(parseSupabaseStatus(stdout)).toEqual({
        apiUrl: "http://127.0.0.1:54321",
        dbUrl: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
        publishableKey: "sb_publishable_demo",
        secretKey: "sb_secret_demo",
        linkedProjectRef: "abc123",
      });
    });

    it("returns null linkedProjectRef when unlinked and accepts localhost", () => {
      const stdout = JSON.stringify({
        API_URL: "http://localhost:54321",
        DB_URL: "postgresql://postgres:postgres@localhost:54322/postgres",
        PUBLISHABLE_KEY: "pk",
        SECRET_KEY: "sk",
      });

      expect(parseSupabaseStatus(stdout).linkedProjectRef).toBeNull();
    });

    it.each([
      ["non-JSON output", "not json at all", /Could not find JSON/],
      ["malformed JSON", "{ bad json }", /Failed to parse JSON/],
      [
        "missing required keys",
        JSON.stringify({ API_URL: "http://127.0.0.1:54321" }),
        /missing required fields: DB_URL, PUBLISHABLE_KEY, SECRET_KEY/,
      ],
      [
        "non-local API_URL",
        JSON.stringify({
          API_URL: "https://example.supabase.co",
          DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
          PUBLISHABLE_KEY: "pk",
          SECRET_KEY: "sk",
        }),
        /Refusing non-local API_URL/,
      ],
      [
        "non-local DB_URL",
        JSON.stringify({
          API_URL: "http://127.0.0.1:54321",
          DB_URL: "postgresql://postgres:postgres@db.example.supabase.co:5432/postgres",
          PUBLISHABLE_KEY: "pk",
          SECRET_KEY: "sk",
        }),
        /Refusing non-local DB_URL/,
      ],
    ])("rejects %s", (_, stdout, pattern) => {
      expect(() => parseSupabaseStatus(stdout)).toThrow(pattern);
    });
  });

  describe("formatDevEnv and formatTestEnv", () => {
    it("formats the expected env files", () => {
      const status = parseSupabaseStatus(SAMPLE_JSON);

      expect(formatDevEnv(status)).toBe(
        [
          "NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321",
          "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_demo",
          "SUPABASE_SECRET_KEY=sb_secret_demo",
          "",
        ].join("\n"),
      );

      expect(formatTestEnv(status)).toBe(
        [
          "TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres",
          "TEST_SUPABASE_URL=http://127.0.0.1:54321",
          "TEST_SUPABASE_PUBLISHABLE_KEY=sb_publishable_demo",
          "TEST_SUPABASE_SECRET_KEY=sb_secret_demo",
          "",
        ].join("\n"),
      );
    });
  });

  describe("writeEnvFile", () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(path.join(tmpdir(), "setup-test-"));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it("writes new files, preserves existing files by default, and overwrites with --force", () => {
      const target = path.join(dir, ".env.test.local");

      expect(writeEnvFile(target, "FIRST=1\n")).toBe("written");
      expect(readFileSync(target, "utf8")).toBe("FIRST=1\n");

      writeFileSync(target, "CUSTOM=keep\n", "utf8");
      expect(writeEnvFile(target, "SECOND=2\n")).toBe("skipped");
      expect(readFileSync(target, "utf8")).toBe("CUSTOM=keep\n");

      expect(writeEnvFile(target, "SECOND=2\n", { force: true })).toBe("overwritten");
      expect(readFileSync(target, "utf8")).toBe("SECOND=2\n");
    });
  });
});
