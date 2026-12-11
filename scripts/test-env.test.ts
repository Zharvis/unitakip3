import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadTestEnv, resolveTestEnvFile } from "./test-env.mjs";

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr || result.stdout}`);
  }
}

describe("resolveTestEnvFile and loadTestEnv", () => {
  const trackedVars = [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "TEST_ENV_LOADER_A",
    "TEST_ENV_LOADER_B",
  ] as const;

  let baseDir: string;
  let mainRepo: string;
  let worktree: string;
  let plainDir: string;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = Object.fromEntries(trackedVars.map((key) => [key, process.env[key]]));
    for (const key of trackedVars) delete process.env[key];

    baseDir = realpathSync(mkdtempSync(path.join(tmpdir(), "test-env-")));
    mainRepo = path.join(baseDir, "main");
    worktree = path.join(baseDir, "wt");
    plainDir = path.join(baseDir, "plain");

    git(baseDir, "init", mainRepo);
    git(mainRepo, "-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "--no-gpg-sign", "-m", "init");
    git(mainRepo, "worktree", "add", "-b", "wt", worktree);

    mkdirSync(plainDir);
  });

  afterEach(() => {
    for (const key of trackedVars) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    rmSync(baseDir, { recursive: true, force: true });
  });

  describe("resolveTestEnvFile", () => {
    it("falls back to the main checkout in a linked worktree and ignores GIT_DIR overrides", () => {
      const sharedEnv = path.join(mainRepo, ".env.test.local");
      writeFileSync(sharedEnv, "TEST_ENV_LOADER_A=from-main\n");

      expect(resolveTestEnvFile(mainRepo)).toBe(sharedEnv);
      expect(resolveTestEnvFile(worktree)).toBe(sharedEnv);

      process.env.GIT_DIR = path.join(plainDir, ".git");
      expect(resolveTestEnvFile(worktree)).toBe(sharedEnv);
    });

    it("prefers a worktree's own .env.test.local over the main checkout", () => {
      writeFileSync(path.join(mainRepo, ".env.test.local"), "TEST_ENV_LOADER_A=from-main\n");
      const wtEnv = path.join(worktree, ".env.test.local");
      writeFileSync(wtEnv, "TEST_ENV_LOADER_A=from-worktree\n");

      expect(resolveTestEnvFile(worktree)).toBe(wtEnv);
    });

    it.each([
      ["worktree without file anywhere", () => worktree],
      ["main checkout without file", () => mainRepo],
      ["non-git directory", () => plainDir],
    ])("returns null for %s", (_, target) => {
      expect(resolveTestEnvFile(target())).toBeNull();
    });
  });

  describe("loadTestEnv", () => {
    it("loads unset variables from the fallback file without overwriting existing process.env values", () => {
      const sharedEnv = path.join(mainRepo, ".env.test.local");
      writeFileSync(sharedEnv, "TEST_ENV_LOADER_A=from-file\nTEST_ENV_LOADER_B=from-file-b\n");
      process.env.TEST_ENV_LOADER_A = "already-set";

      const loaded = loadTestEnv(worktree, ["TEST_ENV_LOADER_A", "TEST_ENV_LOADER_B"]);

      expect(loaded).toBe(sharedEnv);
      expect(process.env.TEST_ENV_LOADER_A).toBe("already-set");
      expect(process.env.TEST_ENV_LOADER_B).toBe("from-file-b");
    });

    it("returns null and does not load the file when all required variables are already set", () => {
      writeFileSync(path.join(mainRepo, ".env.test.local"), "TEST_ENV_LOADER_A=from-file\nTEST_ENV_LOADER_B=from-file-b\n");
      process.env.TEST_ENV_LOADER_A = "already-set";

      expect(loadTestEnv(worktree, ["TEST_ENV_LOADER_A"])).toBeNull();
      expect(process.env.TEST_ENV_LOADER_B).toBeUndefined();
    });
  });
});
