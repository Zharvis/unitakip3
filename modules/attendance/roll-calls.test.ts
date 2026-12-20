import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { Supabase } from "@/lib/supabase";
import * as rollCalls from "@/modules/attendance/roll-calls";
import { createAdminClient } from "@/utils/supabase/admin";

const boardMocks = vi.hoisted(() => ({
  now: vi.fn(),
  locations: vi.fn(),
}));

vi.mock("@/modules/schedules", () => ({
  board: {
    now: boardMocks.now,
    locations: boardMocks.locations,
  },
}));

type RpcCall = { fn: string; args: Record<string, unknown> };

function fakeTakerClient({
  startId = 10,
  publicId = "k9x2m8",
  setAdded = [2],
  upserted = [{ student_id: 3 }],
  rpcError,
}: {
  startId?: number;
  publicId?: string;
  setAdded?: number[];
  upserted?: { student_id: number }[];
  rpcError?: { code: string; message: string };
} = {}) {
  const rpcCalls: RpcCall[] = [];
  const upsertCalls: unknown[] = [];

  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (rpcError) return { data: null, error: rpcError };
      if (fn === "start_roll_call") return { data: startId, error: null };
      if (fn === "set_roll_call_students") return { data: setAdded, error: null };
      return { data: [], error: null };
    },
    from: (table: string) => {
      if (table === "roll_calls") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { public_id: publicId }, error: null }),
            }),
          }),
        };
      }
      if (table !== "roll_call_students") throw new Error(`Unexpected table: ${table}`);
      return {
        upsert: (rows: unknown) => {
          upsertCalls.push(rows);
          return {
            select: async () => ({ data: upserted, error: null }),
          };
        },
      };
    },
  } as unknown as Supabase;

  return { client, rpcCalls, upsertCalls };
}

function fakeAdminClient({ storeError }: { storeError?: { code: string; message: string } } = {}) {
  const rpcCalls: RpcCall[] = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (storeError) return { data: null, error: storeError };
      return { data: null, error: null };
    },
  } as unknown as Supabase;
  return { client, rpcCalls };
}

const t: rollCalls.Translate = (key) => key;

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  boardMocks.now.mockResolvedValue(
    new Map([
      [
        1,
        {
          studentId: 1,
          locationId: 5,
          block: { label: "Exam", source: "exception", detail: "Room A" },
          startsAt: null,
          endsAt: null,
        },
      ],
    ]),
  );
  boardMocks.locations.mockResolvedValue([{ id: 5, name: "Hall", color: "#224466" }]);
});

afterEach(() => {
  consoleError.mockRestore();
  vi.clearAllMocks();
});

describe("best-effort Block snapshots for Roll call takers", () => {
  it("resolves a lazy blocksFrom getter after the write and stores the Blocks", async () => {
    const taker = fakeTakerClient({ startId: 42, setAdded: [1], upserted: [{ student_id: 1 }] });
    const admin = fakeAdminClient();
    const getAdmin = vi.fn(() => admin.client);

    const created = await rollCalls.start(taker.client, t, {
      titleId: 1,
      scope: { kind: "selection" },
      studentIds: [1],
      blocksFrom: getAdmin,
    });
    await rollCalls.setStudents(taker.client, t, created.id, {
      scope: { kind: "selection" },
      studentIds: [1],
      blocksFrom: getAdmin,
    });
    await rollCalls.addStudents(taker.client, t, created.id, [1], { blocksFrom: getAdmin });

    expect(created).toEqual({ id: 42, publicId: "k9x2m8" });
    expect(getAdmin).toHaveBeenCalledTimes(3);
    expect(taker.rpcCalls[0]?.args.p_students).toEqual([{ student_id: 1 }]);
    expect(taker.upsertCalls[0]).toEqual([{ student_id: 1, roll_call_id: 42 }]);
    expect(admin.rpcCalls).toHaveLength(3);
    for (const call of admin.rpcCalls) {
      expect(call).toEqual({
        fn: "store_roll_call_blocks",
        args: {
          p_roll_call_id: 42,
          p_students: [
            {
              student_id: 1,
              block_label: "Exam",
              block_source: "exception",
              block_detail: "Room A",
              block_location_name: "Hall",
              block_location_color: "#224466",
              block_location_id: 5,
            },
          ],
        },
      });
    }
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("still succeeds and logs when SUPABASE_SECRET_KEY is missing for createAdminClient", async () => {
    const taker = fakeTakerClient({ startId: 77, setAdded: [2], upserted: [{ student_id: 3 }] });
    const prevSecret = process.env.SUPABASE_SECRET_KEY;
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    delete process.env.SUPABASE_SECRET_KEY;
    try {
      const { id } = await rollCalls.start(taker.client, t, {
        titleId: 1,
        scope: { kind: "selection" },
        studentIds: [1],
        blocksFrom: createAdminClient,
      });
      await rollCalls.setStudents(taker.client, t, id, {
        scope: { kind: "selection" },
        studentIds: [2],
        blocksFrom: createAdminClient,
      });
      await rollCalls.addStudents(taker.client, t, id, [3], { blocksFrom: createAdminClient });

      expect(id).toBe(77);
      expect(boardMocks.now).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalledTimes(3);
      for (const [prefix, details] of consoleError.mock.calls) {
        expect(prefix).toBe("[attendance] block snapshot failed");
        expect(details).toMatchObject({ rollCallId: 77 });
      }
    } finally {
      if (prevSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
      else process.env.SUPABASE_SECRET_KEY = prevSecret;
      if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    }
  });

  it("still succeeds and logs when reading the board or storing Blocks fails after commit", async () => {
    const taker = fakeTakerClient({ startId: 55, setAdded: [1], upserted: [{ student_id: 1 }] });
    const failingAdmin = fakeAdminClient({ storeError: { code: "08006", message: "connection lost" } });

    const { id } = await rollCalls.start(taker.client, t, {
      titleId: 1,
      scope: { kind: "selection" },
      studentIds: [1],
      blocksFrom: failingAdmin.client,
    });
    expect(id).toBe(55);

    boardMocks.now.mockRejectedValueOnce(new Error("board read failed"));
    await expect(
      rollCalls.addStudents(taker.client, t, id, [1], { blocksFrom: failingAdmin.client }),
    ).resolves.toBeUndefined();

    expect(consoleError).toHaveBeenCalledTimes(2);
    expect(consoleError.mock.calls.map(([prefix]) => prefix)).toEqual([
      "[attendance] block snapshot failed",
      "[attendance] block snapshot failed",
    ]);
  });

  it("skips the snapshot when no rows were added, the write fails, or blocksFrom is null", async () => {
    const getAdmin = vi.fn(() => fakeAdminClient().client);

    const noAdditions = fakeTakerClient({ setAdded: [], upserted: [] });
    await rollCalls.setStudents(noAdditions.client, t, 12, {
      scope: { kind: "selection" },
      studentIds: [1],
      blocksFrom: getAdmin,
    });
    await rollCalls.addStudents(noAdditions.client, t, 12, [1], { blocksFrom: getAdmin });

    const forbidden = fakeTakerClient({ rpcError: { code: "42501", message: "forbidden" } });
    await expect(
      rollCalls.start(forbidden.client, t, {
        titleId: 1,
        scope: { kind: "selection" },
        studentIds: [1],
        blocksFrom: getAdmin,
      }),
    ).rejects.toMatchObject({ key: "errors.forbidden" });

    const unsnapshotted = fakeTakerClient({ startId: 91 });
    expect(
      await rollCalls.start(unsnapshotted.client, t, {
        titleId: 1,
        scope: { kind: "selection" },
        studentIds: [1],
        blocksFrom: null,
      }),
    ).toEqual({ id: 91, publicId: "k9x2m8" });
    expect(unsnapshotted.rpcCalls[0]?.args.p_students).toEqual([{ student_id: 1 }]);

    expect(getAdmin).not.toHaveBeenCalled();
    expect(boardMocks.now).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  });
});
