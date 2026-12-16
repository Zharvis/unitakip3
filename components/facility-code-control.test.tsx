import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { FacilityCodeControl } from "./facility-code-control";

vi.mock("@/lib/i18n/client", async () => {
  const { testI18n } = await import("@/test/i18n");
  return { useI18n: () => testI18n() };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("FacilityCodeControl", () => {
  test("copies code, resets Copied state after 2s, and syncs initialCode prop changes", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const onRegenerate = vi.fn(async () => ({ code: "W7R3N5Q2" }));
    const { rerender } = render(
      <FacilityCodeControl label="Code" initialCode="K9X2M8P4" onRegenerate={onRegenerate} />,
    );

    expect(screen.getByText("K9X2-M8P4")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy facility code" }));
    });
    expect(writeText).toHaveBeenCalledExactlyOnceWith("K9X2-M8P4");
    expect(screen.getByText("Copied")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByText("Copied")).toBeNull();
    expect(screen.getByText("Copy")).toBeTruthy();

    rerender(<FacilityCodeControl label="Code" initialCode="ABCD2345" onRegenerate={onRegenerate} />);
    expect(screen.getByText("ABCD-2345")).toBeTruthy();
  });

  test("forwards notifications to onNotify when supplied and shows error on clipboard failure", async () => {
    const ui = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(new Error("denied"));
    const onNotify = vi.fn();
    const onRegenerate = vi.fn(async () => ({ code: "W7R3N5Q2" }));

    render(
      <FacilityCodeControl
        label="Code"
        initialCode="K9X2M8P4"
        onRegenerate={onRegenerate}
        onNotify={onNotify}
      />,
    );

    await ui.click(screen.getByRole("button", { name: "Copy facility code" }));
    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith("error", "Something went wrong."),
    );

    await ui.click(screen.getByRole("button", { name: "Regenerate" }));
    await ui.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Regenerate" }));
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("ok", "Facility code regenerated"));
    expect(screen.getByText("W7R3-N5Q2")).toBeTruthy();
  });
});
