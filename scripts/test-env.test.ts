import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadTestEnv, localAppEnv } from "./test-env.mjs";
import { claimStack, linkedWorktree } from "./worktree-stack.mjs";

const VARS = ["TEST_DATABASE_URL", "TEST_SUPABASE_URL"] as const;
const envFor = (basePort: number) =>
  `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:${basePort + 2}/postgres\nTEST_SUPABASE_URL=http://127.0.0.1:${basePort + 1}\n`;

describe("loadTestEnv", () => {
  let base: string;
  let main: string;
  let worktree: string;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = Object.fromEntries(VARS.map((key) => [key, process.env[key]]));
    for (const key of VARS) delete process.env[key];

    // The files git writes for a linked worktree, without running git.
    base = realpathSync(mkdtempSync(path.join(tmpdir(), "test-env-")));
    main = path.join(base, "main");
    worktree = path.join(base, "wt");
    const gitDir = path.join(main, ".git", "worktrees", "wt");
    mkdirSync(gitDir, { recursive: true });
    mkdirSync(path.join(worktree, "supabase"), { recursive: true });
    writeFileSync(path.join(gitDir, "commondir"), "../..\n");
    writeFileSync(path.join(gitDir, "gitdir"), `${worktree}/.git\n`);
    writeFileSync(path.join(worktree, ".git"), `gitdir: ${gitDir}\n`);
    writeFileSync(path.join(worktree, "supabase", "config.toml"), 'project_id = "app"\n');
    writeFileSync(path.join(main, ".env.test.local"), envFor(54320));
  });

  afterEach(() => {
    for (const key of VARS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    rmSync(base, { recursive: true, force: true });
  });

  const claim = () => claimStack(worktree, linkedWorktree(worktree)!, () => true);

  it("loads the main checkout's file there, without overwriting variables already set", () => {
    process.env.TEST_SUPABASE_URL = "http://already.set";
    expect(loadTestEnv(main, VARS)).toBe(path.join(main, ".env.test.local"));
    expect(process.env.TEST_DATABASE_URL).toContain(":54322/");
    expect(process.env.TEST_SUPABASE_URL).toBe("http://already.set");
  });

  it("returns null in a main checkout without the file", () => {
    rmSync(path.join(main, ".env.test.local"));
    expect(loadTestEnv(main, VARS)).toBeNull();
  });

  it("refuses in a linked worktree without a stack, also with a copy of the main checkout's file", () => {
    expect(() => loadTestEnv(worktree, VARS)).toThrow("pnpm db:worktree");
    writeFileSync(path.join(worktree, ".env.test.local"), envFor(54320));
    expect(() => loadTestEnv(worktree, VARS)).toThrow("pnpm db:worktree");
    expect(process.env.TEST_DATABASE_URL).toBeUndefined();
  });

  it("loads a linked worktree's file only when it points at the worktree's own stack", async () => {
    const { basePort } = await claim();
    expect(() => loadTestEnv(worktree, VARS)).toThrow("missing or isn't for its own");
    writeFileSync(path.join(worktree, ".env.test.local"), envFor(54320));
    expect(() => loadTestEnv(worktree, VARS)).toThrow("missing or isn't for its own");
    expect(process.env.TEST_DATABASE_URL).toBeUndefined();

    writeFileSync(path.join(worktree, ".env.test.local"), envFor(basePort));
    loadTestEnv(worktree, VARS);
    expect(process.env.TEST_DATABASE_URL).toContain(`:${basePort + 2}/`);
  });

  it("needs neither file nor stack when every variable is set", () => {
    for (const key of VARS) process.env[key] = "explicit";
    expect(loadTestEnv(worktree, VARS)).toBeNull();
    expect(process.env.TEST_DATABASE_URL).toBe("explicit");
  });
});

describe("localAppEnv", () => {
  const set = (url: string, secretKey = "secret") => {
    vi.stubEnv("TEST_SUPABASE_URL", url);
    vi.stubEnv("TEST_SUPABASE_PUBLISHABLE_KEY", "publishable");
    vi.stubEnv("TEST_SUPABASE_SECRET_KEY", secretKey);
  };
  // No .git and no .env.test.local: a main checkout with only the variables set here.
  const root = path.join(tmpdir(), "no-such-checkout");

  afterEach(() => vi.unstubAllEnvs());

  it("points an app server at the local stack, with Web Push and cron off", () => {
    set("http://127.0.0.1:54321");
    expect(localAppEnv(root)).toMatchObject({
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "publishable",
      SUPABASE_SECRET_KEY: "secret",
      VAPID_PRIVATE_KEY: "",
      CRON_SECRET: "",
    });
  });

  it("refuses the hosted project, and a missing variable", () => {
    set("https://project.supabase.co");
    expect(() => localAppEnv(root)).toThrow("not the local stack");
    set("http://127.0.0.1:54321", "");
    expect(() => localAppEnv(root)).toThrow("TEST_SUPABASE_SECRET_KEY not set");
  });
});
