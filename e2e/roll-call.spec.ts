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
  await row(ada.id).getByRole("button", { name: present.name, exact: true }).click();
  await row(ben.id).getByRole("button", { name: absent.name, exact: true }).click();
  await row(cem.id).getByRole("button", { name: t("attendance.take.otherPick") }).click();
  await page
    .getByRole("dialog", { name: t("attendance.take.otherTitle", { name: `${cem.first_name} ${cem.last_name}` }) })
    .getByRole("button", { name: excused.name, exact: true })
    .click();

  await expect(page.getByText(t("attendance.take.allMarked", { total: 3 }))).toBeVisible();
  // Every mark is saved once no row is busy.
  await expect(page.locator("li[data-student][aria-busy]")).toHaveCount(0);

  await page.reload();

  await expect(page.getByText(t("attendance.take.allMarked", { total: 3 }))).toBeVisible();
  await expect(row(ada.id).getByRole("button", { name: present.name, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(row(ben.id).getByRole("button", { name: absent.name, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(
    row(cem.id).getByRole("button", { name: t("attendance.take.otherHeld", { mark: excused.name }) }),
  ).toBeVisible();
});
