import { beforeAll, describe, expect, test } from "vitest";
import { setupFixtures, signIn, type UserClient } from "@/integration/fixtures";
import { homePath, readLandingInput } from "@/lib/access";
import { UserError } from "@/lib/action";
import { resolveActiveViewer, resolveRollCallAccess, resolveStaffAccess } from "@/lib/auth";
import { getFacilityCode, regenerateFacilityCode } from "@/lib/facilities";
import { FACILITY_CODE_RE } from "@/lib/facility-code";
import { joinFacilityByCode } from "@/lib/waiting-room";

const fx = setupFixtures();

let activeFac: { id: number; public_id: string; name: string; join_code: string };
let inactiveFac: { id: number; public_id: string; name: string; join_code: string };
let activeStudentId: number;
let inactiveFacilityStudentId: number;

let clients: {
  activeStaff: UserClient;
  activeFacilityAdmin: UserClient;
  activeLegacyAdmin: UserClient;
  activeStudent: UserClient;
  activeTaker: UserClient;
  activePending: UserClient;
  unassignedPending: UserClient;
  inactiveStaff: UserClient;
  inactiveFacilityAdmin: UserClient;
  inactiveStudent: UserClient;
  inactiveTaker: UserClient;
  systemAdmin: UserClient;
};

beforeAll(async () => {
  [activeFac, inactiveFac] = await Promise.all([
    fx.facility({ name: "Oak House", isActive: true }),
    fx.facility({ name: "Pine House", isActive: false }),
  ]);
  [activeStudentId, inactiveFacilityStudentId] = await Promise.all([
    fx.student({ firstName: "Oak", lastName: "Student", facilityId: activeFac.id }).then((s) => s.id),
    fx.student({ firstName: "Pine", lastName: "Student", facilityId: inactiveFac.id }).then((s) => s.id),
  ]);

  const [
    activeStaff,
    activeFacilityAdmin,
    activeLegacyAdmin,
    activeStudent,
    activeTaker,
    activePending,
    unassignedPending,
    inactiveStaff,
    inactiveFacilityAdmin,
    inactiveStudent,
    inactiveTaker,
    systemAdmin,
  ] = await Promise.all([
    fx.staff(activeFac.id).then(signIn),
    fx.facilityAdmin(activeFac.id).then(signIn),
    fx.admin(activeFac.id).then(signIn),
    fx.studentAccount(activeStudentId, activeFac.id).then(signIn),
    fx
      .student({ firstName: "Oak", lastName: "Taker", facilityId: activeFac.id })
      .then((s) => fx.rollCallTaker(s.id, activeFac.id))
      .then(signIn),
    fx.pendingUser(activeFac.id).then(signIn),
    fx.unassignedPendingUser().then(signIn),
    fx.staff(inactiveFac.id).then(signIn),
    fx.facilityAdmin(inactiveFac.id).then(signIn),
    fx.studentAccount(inactiveFacilityStudentId, inactiveFac.id).then(signIn),
    fx
      .student({ firstName: "Pine", lastName: "Taker", facilityId: inactiveFac.id })
      .then((s) => fx.rollCallTaker(s.id, inactiveFac.id))
      .then(signIn),
    fx.systemAdmin().then(signIn),
  ]);

  clients = {
    activeStaff,
    activeFacilityAdmin,
    activeLegacyAdmin,
    activeStudent,
    activeTaker,
    activePending,
    unassignedPending,
    inactiveStaff,
    inactiveFacilityAdmin,
    inactiveStudent,
    inactiveTaker,
    systemAdmin,
  };
});

describe("facilities table RLS and join_code protection", () => {
  test("signed-in users read only their own Facility metadata and never join_code", async () => {
    expect(activeFac.join_code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(activeFac.public_id).toMatch(/^[0-9a-hjkmnp-tv-z]{6}$/);

    for (const client of [clients.activePending, clients.activeStaff, clients.activeFacilityAdmin, clients.activeStudent]) {
      const { data, error } = await client.from("facilities").select("id, public_id, name, is_active");
      expect(error).toBeNull();
      expect(data).toEqual([
        { id: activeFac.id, public_id: activeFac.public_id, name: activeFac.name, is_active: true },
      ]);

      const { error: joinCodeError } = await client.from("facilities").select("join_code");
      expect(joinCodeError?.code).toBe("42501");
    }

    for (const client of [clients.unassignedPending, clients.systemAdmin]) {
      const { data, error } = await client.from("facilities").select("id, public_id, name, is_active");
      expect(error).toBeNull();
      expect(data).toEqual([]);
    }
  });
});

describe("server viewer loading and access resolution", () => {
  test.each([
    { key: "activeStaff" as const, role: "staff", fac: "active" as const, facilityActive: true, staffStatus: "ok", rollCallStatus: "ok", viewerStatus: "ok", landing: "/home" },
    { key: "activeFacilityAdmin" as const, role: "facility_admin", fac: "active" as const, facilityActive: true, staffStatus: "ok", rollCallStatus: "ok", viewerStatus: "ok", landing: "/home" },
    { key: "activeLegacyAdmin" as const, role: "admin", fac: "active" as const, facilityActive: true, staffStatus: "ok", rollCallStatus: "ok", viewerStatus: "ok", landing: "/home" },
    { key: "activeStudent" as const, role: "student", fac: "active" as const, facilityActive: true, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "ok", landing: "/me" },
    { key: "activeTaker" as const, role: "student", fac: "active" as const, facilityActive: true, staffStatus: "forbidden", rollCallStatus: "ok", viewerStatus: "ok", landing: "/me" },
    { key: "activePending" as const, role: "pending", fac: "active" as const, facilityActive: true, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "forbidden", landing: "/waiting" },
    { key: "unassignedPending" as const, role: "pending", fac: null, facilityActive: false, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "forbidden", landing: "/waiting" },
    { key: "inactiveStaff" as const, role: "staff", fac: "inactive" as const, facilityActive: false, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "forbidden", landing: "/waiting" },
    { key: "inactiveFacilityAdmin" as const, role: "facility_admin", fac: "inactive" as const, facilityActive: false, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "forbidden", landing: "/waiting" },
    { key: "inactiveStudent" as const, role: "student", fac: "inactive" as const, facilityActive: false, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "forbidden", landing: "/waiting" },
    { key: "inactiveTaker" as const, role: "student", fac: "inactive" as const, facilityActive: false, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "forbidden", landing: "/waiting" },
    { key: "systemAdmin" as const, role: "system_admin", fac: null, facilityActive: false, staffStatus: "forbidden", rollCallStatus: "forbidden", viewerStatus: "forbidden", landing: "/system" },
  ])("$key resolves viewer, access guards, and landing path", async ({
    key,
    role,
    fac,
    facilityActive,
    staffStatus,
    rollCallStatus,
    viewerStatus,
    landing,
  }) => {
    const client = clients[key];
    const [staffRes, rollCallRes, viewerRes] = await Promise.all([
      resolveStaffAccess(client),
      resolveRollCallAccess(client),
      resolveActiveViewer(client),
    ]);

    expect(staffRes.status).toBe(staffStatus);
    expect(rollCallRes.status).toBe(rollCallStatus);
    expect(viewerRes.status).toBe(viewerStatus);

    const expectedFacility = fac === "active" ? activeFac : fac === "inactive" ? inactiveFac : null;
    if (viewerRes.status === "ok") {
      expect(viewerRes.user.role).toBe(role);
      expect(viewerRes.user.facilityId).toBe(expectedFacility?.id ?? null);
      expect(viewerRes.user.facilityName).toBe(expectedFacility?.name ?? null);
      expect(viewerRes.user.facilityActive).toBe(facilityActive);
    }

    const { data: claims } = await client.auth.getClaims();
    const input = await readLandingInput(client, claims!.claims.sub);
    expect(input).not.toBeNull();
    expect(homePath(input!)).toBe(landing);
  });
});

describe("getFacilityCode and regenerateFacilityCode", () => {
  const forbidden = expect.objectContaining({ constructor: UserError, key: "errors.forbidden" });

  test.each([
    "activeStaff",
    "activeStudent",
    "activeTaker",
    "activePending",
    "unassignedPending",
    "inactiveStaff",
    "inactiveFacilityAdmin",
    "inactiveStudent",
    "inactiveTaker",
    "systemAdmin",
  ] as const)("denies %s from viewing or regenerating the Facility code", async (key) => {
    const client = clients[key];
    await expect(getFacilityCode(client)).rejects.toEqual(forbidden);
    await expect(regenerateFacilityCode(client)).rejects.toEqual(forbidden);
  });

  test("lets active facility_admin (and legacy admin) view and regenerate the Facility code without affecting joined Users", async () => {
    const oldCode = await getFacilityCode(clients.activeFacilityAdmin);
    expect(oldCode).toBe(activeFac.join_code);
    expect(await getFacilityCode(clients.activeLegacyAdmin)).toBe(oldCode);

    const newCode = await regenerateFacilityCode(clients.activeFacilityAdmin);
    expect(newCode).toMatch(FACILITY_CODE_RE);
    expect(newCode).not.toBe(oldCode);
    expect(await getFacilityCode(clients.activeFacilityAdmin)).toBe(newCode);

    // Old code fails; new code joins; already-joined Users keep their facility_id.
    const newcomer = await signIn(await fx.unassignedPendingUser());
    await expect(joinFacilityByCode(newcomer, oldCode)).rejects.toEqual(
      expect.objectContaining({ constructor: UserError, key: "errors.invalidFacilityCode" }),
    );
    expect(await joinFacilityByCode(newcomer, newCode)).toEqual({
      facilityId: activeFac.id,
      facilityName: activeFac.name,
    });

    const staffViewer = await resolveStaffAccess(clients.activeStaff);
    expect(staffViewer.status).toBe("ok");
    if (staffViewer.status === "ok") {
      expect(staffViewer.staff.facilityId).toBe(activeFac.id);
    }
  });
});
