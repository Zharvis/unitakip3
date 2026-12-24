// A Uni plan submission from both sides (docs/modules/schedules.md): a Student account proposes a
// new Uni plan, staff confirm it, and the Student's Uni plan is the one sent.
import { expect, t, test, uniqueName } from "./fixtures";

test("staff confirm a student's Uni plan submission", async ({ seed, signedIn }) => {
  const facility = await seed.facility();
  const ada = await seed.student(facility.id, "Ada");
  const studentPage = await signedIn(await seed.user("student", facility.id, ada.id));
  const staffPage = await signedIn(await seed.user("staff", facility.id));
  const lecture = uniqueName("Law lecture");

  // The student adds one entry and sends the draft.
  await studentPage.goto("/me/week/uni-plan/edit");
  await studentPage.getByRole("button", { name: t("plan.addEntry") }).click();
  const entry = studentPage
    .getByRole("form", { name: t("plan.newEntry") })
    .or(studentPage.getByRole("dialog", { name: t("plan.newEntry") }));
  await entry.getByRole("textbox", { name: t("common.title") }).fill(lecture);
  // On the form's default days: the shown day, or every workday once the editor has measured itself
  // as wide. The button counts them ("Kayıt ekle", "5 kayıt ekle").
  await entry.getByRole("button", { name: new RegExp(`${t("plan.addEntry")}$`, "i") }).click();
  await studentPage.getByRole("button", { name: t("myWeek.edit.submit") }).click();
  await studentPage.waitForURL(/\/me\/week\/uni-plan$/);
  // Sent, not yet in effect: the Uni plan shown is still the empty one.
  await expect(studentPage.getByRole("button", { name: t("myWeek.uniPlan.withdraw") })).toBeVisible();
  await expect(studentPage.getByText(lecture)).toHaveCount(0);

  // Staff find it among the submissions waiting for review and confirm it.
  await staffPage.goto("/submissions");
  // By both words: once loaded, the sidebar's count reads much like "review", and the list below
  // links the Student's name too.
  await staffPage
    .getByRole("link", { name: t("submissions.review") })
    .filter({ hasText: `${ada.first_name} ${ada.last_name}` })
    .click();
  await staffPage.getByRole("button", { name: t("submissions.confirm") }).click();
  await staffPage
    .getByRole("alertdialog", { name: t("submissions.confirmPrompt", { name: `${ada.first_name} ${ada.last_name}` }) })
    .getByRole("button", { name: t("common.confirm") })
    .click();
  await expect(staffPage.getByText(t("submissions.status.confirmed")).first()).toBeVisible();

  // The student's Uni plan is now the one sent.
  await studentPage.reload();
  await expect(studentPage.getByRole("button", { name: t("myWeek.uniPlan.withdraw") })).toHaveCount(0);
  await expect(studentPage.getByText(lecture).first()).toBeVisible();
});
