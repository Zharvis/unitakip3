// Staff take a Roll call: start one, pick its title, mark every student, and the marks are still
// there after a reload (each tap saves at once, see docs/modules/attendance.md).
import { expect, t, test } from "./fixtures";

test("staff take a Roll call and its marks survive a reload", async ({ seed, signedIn }) => {
  const facility = await seed.facility();
  const [ada, ben, cem] = [
    await seed.student(facility.id, "Ada"),
    await seed.student(facility.id, "Ben"),
    await seed.student(facility.id, "Cem"),
  ];
  const title = await seed.rollCallTitle(facility.id);
  const { present, absent, excused } = await seed.seededMarks(facility.id);
  const page = await signedIn(await seed.user("staff", facility.id));

  // Opening the page starts a Roll call of everyone in the Facility: our three Students.
  await page.goto("/attendance/new");
  await page.waitForURL(/\/attendance\/(?!new)[^/]+$/);

  // A title first: an untitled open Roll call asks before the page is left.
  await page.getByRole("combobox", { name: t("attendance.start.titleStep") }).click();
  await page.getByRole("option", { name: title.name }).click();
  await expect(page.getByRole("combobox", { name: t("attendance.start.titleStep") })).toContainText(title.name);

  const row = (studentId: number) => page.locator(`li[data-student="${studentId}"]`);
  const fullName = (s: { first_name: string; last_name: string }) => `${s.first_name} ${s.last_name}`;
  const markButton = (s: { id: number; first_name: string; last_name: string }, mark: string) =>
    row(s.id).getByRole("button", { name: t("attendance.take.markButton", { name: fullName(s), mark }) });
  // The name cycles present → absent; every other mark is in the sheet the mark button opens.
  await row(ada.id).locator("[data-name]").click();
  await row(ben.id).locator("[data-name]").click();
  await row(ben.id).locator("[data-name]").click();
  await markButton(cem, t("attendance.take.unmarked")).click();
  await page.getByRole("dialog", { name: fullName(cem) }).getByRole("button", { name: excused.name, exact: true }).click();
  await page.keyboard.press("Escape");

  await expect(page.getByText(t("attendance.take.allMarked", { total: 3 }))).toBeVisible();
  // Every mark is saved once no row is busy.
  await expect(page.locator("li[data-student][aria-busy]")).toHaveCount(0);

  await page.reload();

  await expect(page.getByText(t("attendance.take.allMarked", { total: 3 }))).toBeVisible();
  await expect(markButton(ada, present.name)).toBeVisible();
  await expect(markButton(ben, absent.name)).toBeVisible();
  await expect(markButton(cem, excused.name)).toBeVisible();
});
