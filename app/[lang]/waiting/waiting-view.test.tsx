import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ActionState } from "@/lib/action";

const mocks = vi.hoisted(() => ({
  joinFacilityAction: vi.fn<(_prev: ActionState, form: FormData) => Promise<ActionState>>(),
  leaveFacilityAction: vi.fn<(_prev: ActionState, form: FormData) => Promise<ActionState>>(),
  checkAccessAction: vi.fn<() => Promise<{ approved: boolean; error?: { key: string } }>>(),
  replace: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/app/[lang]/waiting/actions", () => ({
  joinFacilityAction: mocks.joinFacilityAction,
  leaveFacilityAction: mocks.leaveFacilityAction,
  checkAccessAction: mocks.checkAccessAction,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: mocks.replace }) }));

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
  mocks.checkAccessAction.mockReset().mockResolvedValue({ approved: false });
  mocks.replace.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

const waitingPending = {
  email: "pending@example.test",
  role: "pending" as const,
  facilityId: 2,
  facilityName: "Oak House",
  facilityActive: true,
};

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
    expect(screen.getByRole("button", { name: "waiting.checkAgain" })).toBeTruthy();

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
      label: "Guest without a Module",
      user: {
        email: "guest@example.test",
        role: "guest" as const,
        facilityId: 2,
        facilityName: "Oak House",
        facilityActive: true,
      },
      heading: "waiting.guestHeading",
      body: 'waiting.guestBody:{"facility":"Oak House"}',
    },
    {
      label: "Guest in deactivated Facility",
      user: {
        email: "guest@example.test",
        role: "guest" as const,
        facilityId: 3,
        facilityName: "Pine House",
        facilityActive: false,
      },
      heading: "waiting.facilityInactiveHeading",
      body: 'waiting.facilityInactiveBody:{"facility":"Pine House"}',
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
  ])("State 3 ($label): shows status naming Facility with NO Change facility button", ({ user, heading, body }) => {
    render(<WaitingView user={user} />);

    expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
    expect(screen.getByText(body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "waiting.changeFacility" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "waiting.checkAgain" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "nav.signOut" })).toBeTruthy();
  });

  test("checks every 30 seconds while waiting and lets the User in once approved", async () => {
    vi.useFakeTimers();
    mocks.checkAccessAction.mockResolvedValueOnce({ approved: false }).mockResolvedValueOnce({ approved: true });
    render(<WaitingView user={waitingPending} />);
    expect(screen.getByText("waiting.autoCheck")).toBeTruthy();

    await act(() => vi.advanceTimersByTimeAsync(29_000));
    expect(mocks.checkAccessAction).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(mocks.checkAccessAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("waiting.approved")).toBeNull();

    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(mocks.checkAccessAction).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status").textContent).toBe("waiting.approved");
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(mocks.replace).toHaveBeenCalledWith("/");

    // Once approved it stops checking.
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(mocks.checkAccessAction).toHaveBeenCalledTimes(2);
  });

  test("Check again checks now and says so when still waiting", async () => {
    const user = userEvent.setup();
    render(<WaitingView user={waitingPending} />);

    await user.click(screen.getByRole("button", { name: "waiting.checkAgain" }));

    expect((await screen.findByRole("status")).textContent).toBe("waiting.stillWaiting");
    expect(mocks.checkAccessAction).toHaveBeenCalledTimes(1);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  test("an approved Guest who checks again hears that they still have no access, not that they await approval", async () => {
    const user = userEvent.setup();
    render(<WaitingView user={{ ...waitingPending, role: "guest" }} />);

    await user.click(screen.getByRole("button", { name: "waiting.checkAgain" }));

    expect((await screen.findByRole("status")).textContent).toBe("waiting.guestStillWaiting");
  });

  test("an unassigned pending User, who has no one to approve them yet, is not checked", async () => {
    vi.useFakeTimers();
    render(<WaitingView user={{ ...waitingPending, facilityId: null, facilityName: null, facilityActive: false }} />);

    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(mocks.checkAccessAction).not.toHaveBeenCalled();
  });
});
