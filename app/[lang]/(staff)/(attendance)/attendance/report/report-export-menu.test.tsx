import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { ReportMatrix } from "@/modules/attendance/report-model";
import { ReportExportMenu } from "./report-export-menu";

const pdf = vi.hoisted(() => vi.fn());
const jpeg = vi.hoisted(() => vi.fn());

vi.mock("@/lib/i18n/client", () => ({
  useI18n: () => ({
    t: (key: string) => (key === "attendance.report.title" ? "Yoklama raporu" : key),
    f: {
      isoDate: (d: string) => d,
      dateTime: () => "now",
      time: () => "08:00",
      number: (n: number) => String(n).replace(".", ","),
    },
  }),
}));
vi.mock("@/modules/attendance/report-export-pdf", () => ({ exportReportPdfBlob: pdf }));
vi.mock("@/modules/attendance/report-export-jpeg", () => ({ exportReportJpegBlob: jpeg }));

const matrix = { rollCalls: [], marks: [], cells: {} } as unknown as ReportMatrix;

function renderMenu(disabled = false) {
  render(
    <ReportExportMenu
      matrix={matrix}
      sections={[]}
      headed={false}
      levels={{} as never}
      overallAverage={null}
      rollCallRates={{}}
      period={{ from: "2026-01-01", to: "2026-01-31" } as never}
      sort={"name" as never}
      groupName={null}
      titleName={null}
      disabled={disabled}
    />,
  );
  return screen.getByRole("button", { name: "attendance.report.export" });
}

beforeEach(() => {
  pdf.mockReset().mockResolvedValue(new Blob(["pdf"]));
  jpeg.mockReset().mockResolvedValue({ ok: true, blob: new Blob(["jpeg"]) });
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

test("the trigger opens a menu with one named item per format", async () => {
  const user = userEvent.setup();
  const trigger = renderMenu();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");

  await user.click(trigger);

  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual([
    "attendance.report.exportPdf",
    "attendance.report.exportJpeg",
    "attendance.report.exportCsv",
  ]);
});

test.each([
  { item: "attendance.report.exportPdf", ran: pdf, other: jpeg, ext: ".pdf" },
  { item: "attendance.report.exportJpeg", ran: jpeg, other: pdf, ext: ".jpg" },
])("choosing $item runs that export, downloads a $ext file and closes the menu", async ({ item, ran, other, ext }) => {
  const user = userEvent.setup();
  const download = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    download(this.download);
  });
  const trigger = renderMenu();

  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: item }));

  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(download.mock.calls[0][0]).toMatch(new RegExp(`^yoklama-raporu-2026-01-01_2026-01-31\\${ext}$`));
  expect(ran).toHaveBeenCalledOnce();
  expect(other).not.toHaveBeenCalled();
  expect(screen.queryByRole("menu")).toBeNull();
});

test("choosing CSV downloads a localized .csv file, without loading the PDF or JPEG renderer", async () => {
  const user = userEvent.setup();
  const download = vi.fn();
  let blob: Blob | undefined;
  URL.createObjectURL = vi.fn((b: Blob) => {
    blob = b;
    return "blob:x";
  }) as typeof URL.createObjectURL;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    download(this.download);
  });
  const trigger = renderMenu();

  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: "attendance.report.exportCsv" }));

  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(download.mock.calls[0][0]).toBe("yoklama-raporu-2026-01-01_2026-01-31.csv");
  expect(blob?.type).toBe("text/csv;charset=utf-8");
  // A decimal comma locale gets semicolons, as Excel expects there.
  expect((await blob!.text()).split("\r\n")[0]).toContain(";");
  expect(pdf).not.toHaveBeenCalled();
  expect(jpeg).not.toHaveBeenCalled();
});

test("the keyboard opens the menu, runs an item and gets focus back on the trigger", async () => {
  const user = userEvent.setup();
  const trigger = renderMenu();

  trigger.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.getByRole("menuitem", { name: "attendance.report.exportPdf" })).toBe(document.activeElement));
  await user.keyboard("{ArrowDown}{Enter}");

  await waitFor(() => expect(jpeg).toHaveBeenCalledOnce());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

test("Escape closes the menu without exporting and returns focus to the trigger", async () => {
  const user = userEvent.setup();
  const trigger = renderMenu();

  await user.click(trigger);
  await screen.findByRole("menu");
  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(document.activeElement).toBe(trigger);
  expect(pdf).not.toHaveBeenCalled();
  expect(jpeg).not.toHaveBeenCalled();
});

test("a failed JPEG export says so in a toast", async () => {
  const user = userEvent.setup();
  jpeg.mockResolvedValue({ ok: false, reason: "too-large" });
  const trigger = renderMenu();

  await user.click(trigger);
  await user.click(await screen.findByRole("menuitem", { name: "attendance.report.exportJpeg" }));

  await screen.findByText("attendance.report.exportJpegTooLarge");
});

test("a disabled menu cannot be opened", async () => {
  const user = userEvent.setup();
  const trigger = renderMenu(true);

  await user.click(trigger);

  expect((trigger as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("menu")).toBeNull();
});
