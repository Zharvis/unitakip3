import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { SystemFacilityUser } from "@/lib/system";
import { FacilityUsers } from "./facility-users";

const actions = vi.hoisted(() => ({
  setFacilityUserRoleAction: vi.fn(async () => ({})),
}));

vi.mock("./actions", () => actions);
vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

const SOLE_ADMIN: SystemFacilityUser = {
  id: "u-admin",
  fullName: "Ada Admin",
  email: "ada@example.test",
  role: "facility_admin",
};
const STAFF: SystemFacilityUser = {
  id: "u-staff",
  fullName: "Bora Staff",
  email: "bora@example.test",
  role: "staff",
};
const PENDING: SystemFacilityUser = {
  id: "u-pending",
  fullName: "Cem Pending",
  email: "cem@example.test",
  role: "pending",
};
const STUDENT: SystemFacilityUser = {
  id: "u-student",
  fullName: "Deniz Student",
  email: "deniz@example.test",
  role: "student",
};

beforeEach(() => {
  actions.setFacilityUserRoleAction.mockClear();
});

describe("FacilityUsers", () => {
  test("shows a Guest with their role and nothing to do about it: access is the Facility admin's", () => {
    const guest: SystemFacilityUser = { id: "u-guest", fullName: "Ece Guest", email: "ece@example.test", role: "guest" };
    render(<FacilityUsers facilityId={4} facilityName="Oak House" users={[guest]} />);

    const row = within(screen.getByRole("listitem"));
    expect(row.getByText("Ece Guest")).toBeTruthy();
    expect(row.getByText("Guest")).toBeTruthy();
    expect(row.queryByRole("button")).toBeNull();
  });

  test("lists only name, email, and role; allows sole-admin recovery demotion, admin promotion, and pending removal", async () => {
    const ui = userEvent.setup();
    render(
      <FacilityUsers
        facilityId={4}
        facilityName="Oak House"
        users={[SOLE_ADMIN, STAFF, PENDING, STUDENT]}
      />,
    );

    expect(screen.getByText("ada@example.test")).toBeTruthy();
    expect(screen.getByText("bora@example.test")).toBeTruthy();
    expect(screen.getByText("cem@example.test")).toBeTruthy();
    expect(screen.getByText("deniz@example.test")).toBeTruthy();

    const confirmAndWait = async (
      buttonName: string,
      confirmButtonName: string,
      expectedAction: string,
      expectedUserId: string,
    ) => {
      const btn = screen.getByRole<HTMLButtonElement>("button", { name: buttonName });
      await waitFor(() => expect(btn.disabled).toBe(false));
      await ui.click(btn);
      await ui.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", { name: confirmButtonName }),
      );
      await waitFor(() =>
        expect(actions.setFacilityUserRoleAction).toHaveBeenCalledWith(4, expectedUserId, expectedAction),
      );
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    };

    // Sole facility_admin can be demoted to staff or pending (recovery)
    await confirmAndWait("Demote Ada Admin to staff", "Demote to staff", "demote_to_staff", "u-admin");
    await confirmAndWait("Demote Ada Admin to pending", "Demote to pending", "demote_to_pending", "u-admin");

    // Promote staff & pending to facility_admin
    await confirmAndWait("Make Bora Staff a facility admin", "Make facility admin", "promote_admin", "u-staff");
    await confirmAndWait("Make Cem Pending a facility admin", "Make facility admin", "promote_admin", "u-pending");

    // Remove pending from facility
    await confirmAndWait("Remove Cem Pending from facility", "Remove from facility", "remove_pending", "u-pending");
  });
});
