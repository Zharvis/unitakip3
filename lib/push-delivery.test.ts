import { afterEach, describe, expect, it, vi } from "vitest";
import { WebPushError } from "web-push";

const mockWebPushSend = vi.fn();
vi.mock("web-push", async (importOriginal) => {
  const actual = await importOriginal<typeof import("web-push")>();
  return {
    ...actual,
    sendNotification: (...args: unknown[]) => mockWebPushSend(...args),
  };
});

import {
  createWebPushTransport,
  getVapidConfig,
  schedulePushTask,
} from "@/lib/push-delivery";
import { getVapidPublicKey } from "@/lib/notifications-server";

const SUB = {
  endpoint: "https://push.example/sub-1",
  p256dh: "p256dh-key",
  auth: "auth-secret",
};

const PAYLOAD = {
  title: "New Uni plan submission",
  body: "A student submitted a Uni plan for review.",
  link: "/submissions/42",
};

const VAPID = {
  publicKey: "pub-key",
  privateKey: "priv-key",
  subject: "mailto:ops@example.org",
};

afterEach(() => {
  mockWebPushSend.mockReset();
  vi.restoreAllMocks();
});

describe("getVapidConfig", () => {
  it("returns null unless all three VAPID env vars are set and non-blank", () => {
    const prev = {
      pub: process.env.VAPID_PUBLIC_KEY,
      priv: process.env.VAPID_PRIVATE_KEY,
      sub: process.env.VAPID_SUBJECT,
    };
    try {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      delete process.env.VAPID_SUBJECT;
      expect(getVapidConfig()).toBeNull();

      process.env.VAPID_PUBLIC_KEY = "pub";
      process.env.VAPID_PRIVATE_KEY = "priv";
      process.env.VAPID_SUBJECT = "   ";
      expect(getVapidConfig()).toBeNull();
      expect(getVapidPublicKey()).toBeNull();

      process.env.VAPID_PUBLIC_KEY = "  pub-key  ";
      process.env.VAPID_PRIVATE_KEY = "  priv-key  ";
      process.env.VAPID_SUBJECT = "  mailto:ops@example.org  ";
      expect(getVapidConfig()).toEqual(VAPID);
      expect(getVapidPublicKey()).toBe(VAPID.publicKey);
    } finally {
      if (prev.pub === undefined) delete process.env.VAPID_PUBLIC_KEY;
      else process.env.VAPID_PUBLIC_KEY = prev.pub;
      if (prev.priv === undefined) delete process.env.VAPID_PRIVATE_KEY;
      else process.env.VAPID_PRIVATE_KEY = prev.priv;
      if (prev.sub === undefined) delete process.env.VAPID_SUBJECT;
      else process.env.VAPID_SUBJECT = prev.sub;
    }
  });
});

describe("createWebPushTransport", () => {
  it("sends JSON payload with VAPID details and returns ok on success", async () => {
    mockWebPushSend.mockResolvedValueOnce({ statusCode: 201, body: "", headers: {} });
    const transport = createWebPushTransport(VAPID);

    const outcome = await transport.sendPush(SUB, PAYLOAD);

    expect(outcome).toBe("ok");
    expect(mockWebPushSend).toHaveBeenCalledWith(
      { endpoint: SUB.endpoint, keys: { p256dh: SUB.p256dh, auth: SUB.auth } },
      JSON.stringify(PAYLOAD),
      expect.objectContaining({ vapidDetails: VAPID }),
    );
  });

  it("maps HTTP 404 and 410 WebPushError responses to gone", async () => {
    const transport = createWebPushTransport(VAPID);

    mockWebPushSend.mockRejectedValueOnce(new WebPushError("Not Found", 404, {}, "", SUB.endpoint));
    expect(await transport.sendPush(SUB, PAYLOAD)).toBe("gone");

    mockWebPushSend.mockRejectedValueOnce(new WebPushError("Gone", 410, {}, "", SUB.endpoint));
    expect(await transport.sendPush(SUB, PAYLOAD)).toBe("gone");
  });

  it("logs and returns error on 5xx or network failures without throwing", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const transport = createWebPushTransport(VAPID);

    mockWebPushSend.mockRejectedValueOnce(new WebPushError("Server Error", 502, {}, "", SUB.endpoint));
    expect(await transport.sendPush(SUB, PAYLOAD)).toBe("error");

    mockWebPushSend.mockRejectedValueOnce(new Error("ETIMEDOUT"));
    expect(await transport.sendPush(SUB, PAYLOAD)).toBe("error");

    expect(errSpy).toHaveBeenCalledTimes(2);
  });
});

describe("schedulePushTask", () => {
  it("registers the task via the scheduler without awaiting its completion", async () => {
    let scheduled: (() => Promise<void>) | undefined;
    let taskFinished = false;
    let releaseTask!: () => void;
    const pendingTask = new Promise<void>((resolve) => {
      releaseTask = () => {
        taskFinished = true;
        resolve();
      };
    });

    await schedulePushTask(
      () => pendingTask,
      (cb) => {
        scheduled = cb;
      },
    );

    // Caller returned immediately before the push task completed.
    expect(scheduled).toBeDefined();
    expect(taskFinished).toBe(false);

    const runPromise = scheduled!();
    releaseTask();
    await runPromise;
    expect(taskFinished).toBe(true);
  });

  it("falls back to running inline when scheduler throws outside a Next.js request scope", async () => {
    let ran = false;
    await schedulePushTask(
      async () => {
        ran = true;
      },
      () => {
        throw new Error("after was called outside a request scope");
      },
    );
    expect(ran).toBe(true);
  });
});
