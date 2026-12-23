import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, test } from "vitest";
import {
  claimStack,
  databaseDrift,
  forgetStack,
  linkedWorktree,
  orphanedStacks,
  ownStack,
  requireStack,
  stackDir,
  worktreeConfig,
  writeWorkdir,
  type Stack,
} from "./worktree-stack.mjs";

const repo = path.resolve(import.meta.dirname, "..");
const CONFIG = readFileSync(path.join(repo, "supabase", "config.toml"), "utf8");

describe("worktreeConfig", () => {
  const stack = { projectId: "unitakip3-wt-25010", basePort: 25010 };

  it("changes the project id and moves every port, and nothing else", () => {
    const before = CONFIG.split("\n");
    const after = worktreeConfig(CONFIG, stack).split("\n");
    const changed = after.filter((line, i) => line !== before[i]);
    expect(after).toHaveLength(before.length);
    expect(changed).toEqual([
      'project_id = "unitakip3-wt-25010"',
      "port = 25011",
      "port = 25012",
      "shadow_port = 25010",
      "port = 25019",
      "port = 25013",
      "port = 25014",
      "port = 25017",
    ]);
  });

  test.each([
    ["no project_id", "[api]\nport = 54321\n", "project_id"],
    ["a port it can't move", 'project_id = "a"\n[db]\nport = 64322\n', "port = 64322"],
  ])("throws for %s", (_, toml, message) => {
    expect(() => worktreeConfig(toml, stack)).toThrow(message);
  });
});

test("databaseDrift tells new files from edited and deleted ones", () => {
  expect(databaseDrift({ a: "1", b: "1", c: "1" }, { a: "1", b: "2", d: "1" })).toEqual({ pending: ["d"], stale: ["b", "c"] });
});

describe("in a git repository", () => {
  let base: string;
  let main: string;
  let worktree: string;

  const git = (cwd: string, ...args: string[]) => {
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
    const result = spawnSync("git", args, { cwd, encoding: "utf8", env });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  };
  const addSupabase = (root: string) => {
    mkdirSync(path.join(root, "supabase", "migrations"), { recursive: true });
    mkdirSync(path.join(root, "supabase", "production-versions"));
    writeFileSync(path.join(root, "supabase", "config.toml"), CONFIG);
    writeFileSync(path.join(root, "supabase", "seed.sql"), "");
    writeFileSync(path.join(root, "supabase", "migrations", "1_a.sql"), "");
    writeFileSync(path.join(root, "supabase", "production-versions", "rest-version"), "tested");
  };
  const claim = (root: string) => claimStack(root, linkedWorktree(root)!, () => true);

  beforeEach(() => {
    base = realpathSync(mkdtempSync(path.join(tmpdir(), "worktree-stack-")));
    main = path.join(base, "main");
    worktree = path.join(base, "wt");
    git(base, "init", main);
    git(main, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "--allow-empty", "--no-gpg-sign", "-m", "init");
    git(main, "worktree", "add", "-b", "wt", worktree);
    addSupabase(main);
    addSupabase(worktree);
  });

  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it("tells a linked worktree from a main checkout, and refuses one git no longer knows", () => {
    expect(linkedWorktree(main)).toBeNull();
    expect(linkedWorktree(base)).toBeNull();
    const gitDir = path.join(main, ".git", "worktrees", "wt");
    expect(linkedWorktree(worktree)).toEqual({ gitDir, commonDir: path.join(main, ".git") });
    rmSync(gitDir, { recursive: true });
    expect(() => linkedWorktree(worktree)).toThrow("removed from git");
  });

  it("gives each worktree its own stack and ports, skipping blocks in use", async () => {
    const other = path.join(base, "other");
    git(main, "worktree", "add", "-b", "other", other);
    addSupabase(other);
    expect(requireStack(main)).toBeNull();
    expect(() => requireStack(worktree)).toThrow("pnpm db:worktree");

    const first = await claim(worktree);
    const second = await claimStack(other, linkedWorktree(other)!, (_, ports) => !ports.includes(25015));
    expect([first.projectId, second.projectId]).toEqual(["unitakip3-wt-25000", "unitakip3-wt-25020"]);
    expect(requireStack(worktree)?.stack).toEqual(first);
    expect(requireStack(other)?.stack).toEqual(second);
  });

  it("orphans a stack when its worktree is deleted, not when it moves", async () => {
    const commonDir = path.join(main, ".git");
    const stack = await claim(worktree);
    const moved = path.join(base, "moved");
    git(main, "worktree", "move", worktree, moved);
    expect(orphanedStacks(commonDir)).toEqual([]);

    // Deleted without telling git.
    renameSync(moved, worktree);
    expect(orphanedStacks(commonDir)).toEqual([stack]);

    // Removed by git, then added again under the same name: the new worktree starts without a stack.
    git(main, "worktree", "prune");
    rmSync(worktree, { recursive: true });
    git(main, "worktree", "add", worktree, "wt");
    expect(ownStack(linkedWorktree(worktree)!)).toBeNull();
    expect(orphanedStacks(commonDir)).toEqual([stack]);

    forgetStack(commonDir, stack);
    expect(orphanedStacks(commonDir)).toEqual([]);
  });

  it("writes a workdir with links to the worktree's files and the main checkout's service versions", async () => {
    const commonDir = path.join(main, ".git");
    const stack = await claim(worktree);
    const dir = path.join(stackDir(commonDir, stack), "supabase");
    const version = () => readFileSync(path.join(dir, ".temp", "rest-version"), "utf8");

    writeWorkdir(worktree, commonDir, stack);
    expect(readFileSync(path.join(dir, "config.toml"), "utf8")).toContain(`project_id = "${stack.projectId}"`);
    expect(readlinkSync(path.join(dir, "migrations"))).toBe(path.join(worktree, "supabase", "migrations"));
    expect(version()).toBe("tested");

    mkdirSync(path.join(main, "supabase", ".temp"));
    writeFileSync(path.join(main, "supabase", ".temp", "rest-version"), "linked");
    writeFileSync(path.join(main, "supabase", ".temp", "project-ref"), "production");
    writeWorkdir(worktree, commonDir, stack);
    expect(version()).toBe("linked");
    expect(existsSync(path.join(dir, ".temp", "project-ref"))).toBe(false);
  });

  // The real scripts, copied into the throwaway repository, with stand-ins for pnpm, docker and psql
  // that log their arguments: no command here can reach a real stack.
  describe("the commands", () => {
    let log: string;

    const run = (root: string, script: string, ...args: string[]) => {
      writeFileSync(log, "");
      const result = spawnSync(process.execPath, [path.join(root, "scripts", script), ...args], {
        cwd: root,
        encoding: "utf8",
        env: { NODE_ENV: "test", PATH: path.join(base, "bin"), LOG: log },
      });
      return { status: result.status, stderr: result.stderr, calls: readFileSync(log, "utf8").split("\n").filter(Boolean) };
    };

    beforeEach(() => {
      log = path.join(base, "log");
      mkdirSync(path.join(base, "bin"));
      for (const name of ["pnpm", "docker", "psql"]) {
        const file = path.join(base, "bin", name);
        writeFileSync(file, `#!/bin/sh\necho "${name} $*" >> "$LOG"\n`);
        chmodSync(file, 0o755);
      }
      for (const root of [main, worktree]) cpSync(import.meta.dirname, path.join(root, "scripts"), { recursive: true });
    });

    test.each([
      ["db-stack.mjs", "start"],
      ["db-stack.mjs", "stop"],
      ["db-stack.mjs", "stop", "--all"],
      ["db-reset.mjs"],
      ["db-types.mjs"],
      ["dev-setup.mjs"],
      ["test-db.mjs"],
    ])("%s %s refuses in a worktree without a stack, before running anything", (script, ...args) => {
      const { status, stderr, calls } = run(worktree, script, ...args);
      expect(stderr).toContain("pnpm db:worktree");
      expect(status).not.toBe(0);
      expect(calls).toEqual([]);
    });

    it("stops only its own stack in a worktree that has one", async () => {
      const stack: Stack = await claim(worktree);
      expect(run(worktree, "db-stack.mjs", "stop", "--all")).toMatchObject({ status: 2, calls: [] });
      expect(run(worktree, "db-stack.mjs", "stop").calls).toEqual([
        `pnpm dlx --silent supabase@3.2.0 stop --workdir ${stackDir(path.join(main, ".git"), stack)}`,
      ]);
    });

    it("runs the plain CLI in the main checkout, and makes no worktree stack there", () => {
      expect(run(main, "db-stack.mjs", "start", "-x", "kong").calls).toEqual(["pnpm dlx supabase@3.2.0 start -x kong"]);
      expect(run(main, "db-stack.mjs", "stop").calls).toEqual(["pnpm dlx supabase@3.2.0 stop"]);
      expect(run(main, "db-stack.mjs", "worktree")).toMatchObject({ status: 2, calls: [] });
      expect(run(main, "db-stack.mjs", "worktree", "--remove")).toMatchObject({ status: 2, calls: [] });
    });
  });
});
