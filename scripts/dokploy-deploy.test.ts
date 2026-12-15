import { describe, expect, it } from "vitest";
import {
  builtCommit,
  findTriggeredDeployment,
  HttpError,
  newestCreatedAt,
  retryTransient,
  sameCommit,
  waitForDeployment,
} from "./dokploy-deploy.mjs";

const TITLE = "Release: abc1234";
const BEFORE = "2026-12-15T10:00:00.000Z";

function deployment(overrides: Record<string, unknown>) {
  return { deploymentId: "d-old", title: TITLE, createdAt: BEFORE, status: "done", ...overrides };
}

// A fake clock: sleeping advances time, so a timeout needs no real waiting.
function fakeClock() {
  let time = 0;
  return { now: () => time, sleep: async (ms: number) => void (time += ms) };
}

// Returns each response in turn (an Error is thrown), repeating the last one.
function listFrom(responses: Array<unknown[] | Error>) {
  let call = 0;
  return async () => {
    const response = responses[Math.min(call++, responses.length - 1)];
    if (response instanceof Error) throw response;
    return response;
  };
}

describe("newestCreatedAt and findTriggeredDeployment", () => {
  it("picks the newest createdAt, or null for no deployments", () => {
    expect(newestCreatedAt([])).toBeNull();
    expect(
      newestCreatedAt([deployment({ createdAt: BEFORE }), deployment({ createdAt: "2026-12-15T11:00:00.000Z" })]),
    ).toBe("2026-12-15T11:00:00.000Z");
  });

  it("finds the first deployment with the title created after the baseline", () => {
    const ours = deployment({ deploymentId: "d-ours", createdAt: "2026-12-15T10:01:00.000Z" });
    const list = [
      deployment({ deploymentId: "d-later", createdAt: "2026-12-15T10:02:00.000Z" }),
      deployment({ deploymentId: "d-other", title: "Manual deployment", createdAt: "2026-12-15T10:00:30.000Z" }),
      ours,
      deployment({}),
    ];
    expect(findTriggeredDeployment(list, { after: BEFORE, title: TITLE })).toBe(ours);
    expect(findTriggeredDeployment([deployment({})], { after: BEFORE, title: TITLE })).toBeNull();
    expect(findTriggeredDeployment([deployment({})], { after: null, title: TITLE })?.deploymentId).toBe("d-old");
  });

  it("finds a known deployment by its id, whatever its title has become", () => {
    const renamed = deployment({ deploymentId: "d-ours", title: "fix: a commit message" });
    expect(findTriggeredDeployment([renamed, deployment({})], { after: BEFORE, title: TITLE, id: "d-ours" })).toBe(renamed);
    expect(findTriggeredDeployment([deployment({})], { after: BEFORE, title: TITLE, id: "d-ours" })).toBeNull();
  });

  it.each([
    ["Commit: 5d1d0248954f8704c3d5cd875acc605310940862", "5d1d0248954f8704c3d5cd875acc605310940862"],
    ["Commit: 5d1d024", "5d1d024"],
    ["Manual CI/CD release", null],
    [undefined, null],
  ])("reads the built commit from the description %j", (description, hash) => {
    expect(builtCommit({ description })).toBe(hash);
  });

  it("compares commits by prefix", () => {
    expect(sameCommit("5d1d024", "5d1d0248954f8704c3d5cd875acc605310940862")).toBe(true);
    expect(sameCommit("5d1d0248954f8704c3d5cd875acc605310940862", "aa57e49")).toBe(false);
  });
});

describe("waitForDeployment", () => {
  const NEW = "2026-12-15T10:05:00.000Z";

  it.each(["done", "error", "cancelled"])("returns once the deployment's status is %s", async (status) => {
    const clock = fakeClock();
    const result = await waitForDeployment({
      listDeployments: listFrom([
        [deployment({})],
        [deployment({ deploymentId: "d-new", createdAt: NEW, status: "running" }), deployment({})],
        [deployment({ deploymentId: "d-new", createdAt: NEW, status }), deployment({})],
      ]),
      after: BEFORE,
      title: TITLE,
      timeoutMs: 60_000,
      intervalMs: 1_000,
      ...clock,
    });
    expect(result).toEqual({ outcome: status, deployment: expect.objectContaining({ deploymentId: "d-new", status }) });
    expect(clock.now()).toBe(2_000);
  });

  it("follows the deployment after Dokploy renames it when the build ends", async () => {
    const result = await waitForDeployment({
      listDeployments: listFrom([
        [deployment({ deploymentId: "d-new", createdAt: NEW, status: "running" }), deployment({})],
        [
          deployment({ deploymentId: "d-new", createdAt: NEW, status: "done", title: "fix: a commit message", description: "Commit: abc1234" }),
          deployment({}),
        ],
      ]),
      after: BEFORE,
      title: TITLE,
      timeoutMs: 60_000,
      intervalMs: 1_000,
      ...fakeClock(),
    });
    expect(result).toEqual({ outcome: "done", deployment: expect.objectContaining({ deploymentId: "d-new", description: "Commit: abc1234" }) });
  });

  it("times out while the deployment is queued or running", async () => {
    const clock = fakeClock();
    const queued = await waitForDeployment({
      listDeployments: listFrom([[deployment({})]]),
      after: BEFORE,
      title: TITLE,
      timeoutMs: 10_000,
      intervalMs: 3_000,
      ...clock,
    });
    expect(queued).toEqual({ outcome: "timeout", deployment: null });
    expect(clock.now()).toBe(10_000);

    const running = await waitForDeployment({
      listDeployments: listFrom([[deployment({ deploymentId: "d-new", createdAt: NEW, status: "running" })]]),
      after: BEFORE,
      title: TITLE,
      timeoutMs: 10_000,
      intervalMs: 3_000,
      ...fakeClock(),
    });
    expect(running.outcome).toBe("timeout");
    expect(running.deployment?.deploymentId).toBe("d-new");
  });

  it("rides out a few transient failures but not more, nor a non-transient one", async () => {
    const done = [deployment({ deploymentId: "d-new", createdAt: NEW, status: "done" })];
    const options = { after: BEFORE, title: TITLE, timeoutMs: 60_000, intervalMs: 1_000, maxConsecutiveFailures: 2 };

    const recovered = await waitForDeployment({
      ...options,
      ...fakeClock(),
      listDeployments: listFrom([new HttpError(502, ""), new TypeError("fetch failed"), done]),
    });
    expect(recovered.outcome).toBe("done");

    await expect(
      waitForDeployment({
        ...options,
        ...fakeClock(),
        listDeployments: listFrom([new HttpError(503, ""), new HttpError(503, ""), new HttpError(503, "")]),
      }),
    ).rejects.toThrow("HTTP 503");

    await expect(
      waitForDeployment({ ...options, ...fakeClock(), listDeployments: listFrom([new HttpError(401, "Unauthorized")]) }),
    ).rejects.toThrow("HTTP 401: Unauthorized");
  });
});

describe("retryTransient", () => {
  it("retries transient failures and gives up after the limit", async () => {
    const clock = fakeClock();
    await expect(
      retryTransient(listFrom([new HttpError(500, ""), [deployment({})]]), { retries: 1, delayMs: 5, ...clock }),
    ).resolves.toHaveLength(1);
    await expect(
      retryTransient(listFrom([new HttpError(500, "")]), { retries: 1, delayMs: 5, ...clock }),
    ).rejects.toThrow("HTTP 500");
  });
});
