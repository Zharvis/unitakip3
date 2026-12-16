import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";

const mocks = vi.hoisted(() => ({
  joinFacilityAction: vi.fn<(_prev: ActionState, form: FormData) => Promise<ActionState>>(),
  leaveFacilityAction: vi.fn<(_prev: ActionState, form: FormData) => Promise<ActionState>>(),
  signOut: vi.fn(),
}));

vi.mock("@/app/[lang]/waiting/actions", () => ({
  joinFacilityAction: mocks.joinFacilityAction,
  leaveFacilityAction: mocks.leaveFacilityAction,
}));

vi.mock("@/app/[lang]/login/actions", () => ({
  signOut: mocks.signOut,
}));

vi.mock("@/lib/i18n/client", () => {
  const t = Object.assign(
    (key: string, values?: Record<string, string | number | Date>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
    {
      message: (m: { key: string; values?: Record<string, string | number | Date> }) =>
        m.values ? `${m.key}:${JSON.stringify(m.values)}` : m.key,
    },
  );
  return { useI18n: () => ({ t }) };
});

import { WaitingView } from "@/app/[lang]/waiting/waiting-view";

beforeEach(() => {
  mocks.joinFacilityAction.mockReset();
  mocks.leaveFacilityAction.mockReset();
  mocks.signOut.mockReset();
});

describe("WaitingView", () => {
  test("State 1 (pending, unassigned): submits Facility code and surfaces invalid-code and rate-limit errors", async () => {
    const user = userEvent.setup();
    mocks.joinFacilityAction
      .mockResolvedValueOnce({ error: { key: "errors.invalidFacilityCode" } })
      .mockResolvedValueOnce({ error: { key: "errors.facilityCodeRateLimit" } })
      .mockResolvedValueOnce({ ok: true });

    render(
      <WaitingView
        user={{
          email: "new@example.test",
          role: "pending",
          facilityId: null,
          facilityName: null,
          facilityActive: false,
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "waiting.joinHeading" })).toBeTruthy();
    const input = screen.getByRole("textbox", { name: "waiting.codeLabel" });
    expect(screen.queryByRole("button", { name: "waiting.changeFacility" })).toBeNull();
    expect(screen.getByRole("button", { name: "nav.signOut" })).toBeTruthy();

    await user.type(input, "bad-code");
    await user.click(screen.getByRole("button", { name: "waiting.joinSubmit" }));

    expect((await screen.findByRole("alert")).textContent).toBe("errors.invalidFacilityCode");
    expect(mocks.joinFacilityAction).toHaveBeenCalledTimes(1);
    expect(mocks.joinFacilityAction.mock.calls[0][1].get("code")).toBe("bad-code");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(input);

    // Rate-limit feedback
    await user.clear(input);
    await user.type(input, "k9x2 m8p4");
    await user.click(screen.getByRole("button", { name: "waiting.joinSubmit" }));

    expect((await screen.findByRole("alert")).textContent).toBe("errors.facilityCodeRateLimit");
    expect(mocks.joinFacilityAction.mock.calls[1][1].get("code")).toBe("k9x2 m8p4");

    // Valid submit
    await user.click(screen.getByRole("button", { name: "waiting.joinSubmit" }));
    await waitFor(() => expect(mocks.joinFacilityAction).toHaveBeenCalledTimes(3));
  });

  test("State 2 (pending, active Facility): shows Facility name and triggers Change facility", async () => {
    const user = userEvent.setup();
    mocks.leaveFacilityAction.mockResolvedValueOnce({ ok: true });

    render(
      <WaitingView
        user={{
          email: "pending@example.test",
          role: "pending",
          facilityId: 2,
          facilityName: "Oak House",
          facilityActive: true,
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "waiting.heading" })).toBeTruthy();
    expect(screen.getByText('waiting.pendingFacilityBody:{"facility":"Oak House"}')).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("link", { name: "waiting.checkAgain" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "waiting.changeFacility" }));
    await waitFor(() => expect(mocks.leaveFacilityAction).toHaveBeenCalledTimes(1));
  });

  test("State 2 (pending, inactive Facility): shows inactive Facility notice and Change facility", () => {
    render(
      <WaitingView
        user={{
          email: "pending@example.test",
          role: "pending",
          facilityId: 3,
          facilityName: "Pine House",
          facilityActive: false,
        }}
      />,
    );

    expect(screen.getByText('waiting.pendingFacilityBody:{"facility":"Pine House"}')).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe('waiting.pendingInactiveNotice:{"facility":"Pine House"}');
    expect(screen.getByRole("button", { name: "waiting.changeFacility" })).toBeTruthy();
  });

  test.each([
    {
      label: "unlinked student in active Facility",
      user: {
        email: "stu@example.test",
        role: "student" as const,
        facilityId: 2,
        facilityName: "Oak House",
        facilityActive: true,
      },
      heading: "waiting.studentHeading",
      body: 'waiting.studentFacilityBody:{"facility":"Oak House"}',
    },
    {
      label: "student in deactivated Facility",
      user: {
        email: "stu@example.test",
        role: "student" as const,
        facilityId: 3,
        facilityName: "Pine House",
        facilityActive: false,
      },
      heading: "waiting.facilityInactiveHeading",
      body: 'waiting.facilityInactiveBody:{"facility":"Pine House"}',
    },
    {
      label: "staff in deactivated Facility",
      user: {
        email: "staff@example.test",
        role: "staff" as const,
        facilityId: 3,
        facilityName: "Pine House",
        facilityActive: false,
      },
      heading: "waiting.facilityInactiveHeading",
      body: 'waiting.facilityInactiveBody:{"facility":"Pine House"}',
    },
    {
      label: "facility_admin in deactivated Facility",
      user: {
        email: "fadmin@example.test",
        role: "facility_admin" as const,
        facilityId: 3,
        facilityName: "Pine House",
        facilityActive: false,
      },
      heading: "waiting.facilityInactiveHeading",
      body: 'waiting.facilityInactiveBody:{"facility":"Pine House"}',
    },
    {
      label: "legacy admin in deactivated Facility",
      user: {
        email: "admin@example.test",
        role: "admin" as const,
        facilityId: 3,
        facilityName: "Pine House",
        facilityActive: false,
      },
      heading: "waiting.facilityInactiveHeading",
      body: 'waiting.facilityInactiveBody:{"facility":"Pine House"}',
    },
  ])("State 3 ($label): shows status naming Facility with NO Change facility button", ({ user, heading, body }) => {
    render(<WaitingView user={user} />);

    expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
    expect(screen.getByText(body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "waiting.changeFacility" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: "waiting.checkAgain" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "nav.signOut" })).toBeTruthy();
  });
});
