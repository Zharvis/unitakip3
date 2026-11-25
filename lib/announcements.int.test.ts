import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { UserError } from "@/lib/action";
import {
  createAnnouncement,
  deleteAnnouncement,
  listAnnouncements,
  updateAnnouncement,
} from "@/lib/announcements-server";
import { setupFixtures, signIn } from "@/integration/fixtures";

const fx = setupFixtures();
const createdAnnouncementIds: number[] = [];

afterAll(async () => {
  if (createdAnnouncementIds.length > 0) {
    const { error } = await fx.db.from("announcements").delete().in("id", createdAnnouncementIds);
    if (error) throw new Error(`Announcement cleanup failed: ${error.message}`);
  }
});

describe("Core Announcements server DAL", () => {
  it("creates and lists announcements newest first with author names and Group/Club metadata across roles", async () => {
    const staff = await fx.staff();
    const otherStaff = await fx.staff();
    const admin = await fx.admin();
    const pending = await fx.pendingUser();

    // Give the posting staff member a distinctive display name so we verify Student resolution
    // works despite profiles RLS hiding Staff profiles from Students.
    await fx.db.from("profiles").update({ full_name: "Ms. Rivera" }).eq("id", staff.id);
    await fx.db.from("profiles").update({ full_name: "Mr. Admin" }).eq("id", admin.id);

    const ada = await fx.student({ firstName: "Ada" });
    const grace = await fx.student({ firstName: "Grace" });
    const inactive = await fx.student({ firstName: "Alan" });
    const adaUser = await fx.studentAccount(ada.id);
    const graceUser = await fx.studentAccount(grace.id);
    const inactiveUser = await fx.studentAccount(inactive.id);
    await fx.db.from("students").update({ is_active: false }).eq("id", inactive.id);

    const unlinkedStudent = await fx.pendingUser();
    await fx.db.from("profiles").update({ role: "student", student_id: null }).eq("id", unlinkedStudent.id);

    const alphaGroup = await fx.group("AnnAlpha", [ada.id]);
    const betaGroup = await fx.group("AnnBeta", [grace.id]);
    const roboticsClub = await fx.club("AnnRobotics", [ada.id]);

    const staffClient = await signIn(staff);
    const otherStaffClient = await signIn(otherStaff);
    const adminClient = await signIn(admin);
    const adaClient = await signIn(adaUser);
    const graceClient = await signIn(graceUser);
    const inactiveClient = await signIn(inactiveUser);
    const pendingClient = await signIn(pending);
    const unlinkedClient = await signIn(unlinkedStudent);

    const aEveryone = await createAnnouncement(staffClient, {
      title: "  House rules  ",
      body: "Quiet hours start at 22:00.\r\nPlease keep hallways clear.",
      audienceType: "everyone",
      groupId: null,
    });
    createdAnnouncementIds.push(aEveryone.id);

    const aStudents = await createAnnouncement(staffClient, {
      title: "Dinner moved",
      body: "Dinner is at 18:30.",
      audienceType: "all_students",
      groupId: null,
    });
    createdAnnouncementIds.push(aStudents.id);

    const aStaff = await createAnnouncement(staffClient, {
      title: "Staff shift handover",
      body: "Keys are in cabinet B.",
      audienceType: "all_staff",
      groupId: null,
    });
    createdAnnouncementIds.push(aStaff.id);

    const aAlpha = await createAnnouncement(staffClient, {
      title: "Alpha floor meeting",
      body: "Tonight at 20:00.",
      audienceType: "group",
      groupId: alphaGroup.id,
    });
    createdAnnouncementIds.push(aAlpha.id);

    const aBeta = await createAnnouncement(adminClient, {
      title: "Beta outing",
      body: "Meet at reception.",
      audienceType: "group",
      groupId: betaGroup.id,
    });
    createdAnnouncementIds.push(aBeta.id);

    const aClub = await createAnnouncement(adminClient, {
      title: "Robotics workshop",
      body: "Bring soldering kits.",
      audienceType: "group",
      groupId: roboticsClub.id,
    });
    createdAnnouncementIds.push(aClub.id);

    const ourIds = new Set([aEveryone.id, aStudents.id, aStaff.id, aAlpha.id, aBeta.id, aClub.id]);

    // Staff sees ALL active announcements newest first with resolved authorName and group info.
    const staffList = (await listAnnouncements(otherStaffClient, { supabase: fx.db })).filter((a) => ourIds.has(a.id));
    expect(staffList.map((a) => a.id)).toEqual([
      aClub.id,
      aBeta.id,
      aAlpha.id,
      aStaff.id,
      aStudents.id,
      aEveryone.id,
    ]);

    const everyoneView = staffList.find((a) => a.id === aEveryone.id);
    expect(everyoneView).toMatchObject({
      title: "House rules",
      body: "Quiet hours start at 22:00.\nPlease keep hallways clear.",
      audienceType: "everyone",
      group: null,
      authorName: "Ms. Rivera",
    });

    const clubView = staffList.find((a) => a.id === aClub.id);
    expect(clubView).toMatchObject({
      title: "Robotics workshop",
      audienceType: "group",
      authorName: "Mr. Admin",
      group: {
        id: roboticsClub.id,
        name: roboticsClub.name,
        kind: "club",
      },
    });

    // Student Ada sees everyone, all_students, Alpha, and Robotics — AND still resolves Staff author names!
    const adaList = (await listAnnouncements(adaClient, { supabase: fx.db })).filter((a) => ourIds.has(a.id));
    expect(adaList.map((a) => a.id)).toEqual([aClub.id, aAlpha.id, aStudents.id, aEveryone.id]);
    expect(adaList.find((a) => a.id === aEveryone.id)?.authorName).toBe("Ms. Rivera");
    expect(adaList.find((a) => a.id === aClub.id)?.authorName).toBe("Mr. Admin");
    expect(adaList.find((a) => a.id === aClub.id)?.group?.kind).toBe("club");
    expect(adaList.find((a) => a.id === aAlpha.id)?.group?.kind).toBe("group");

    // Student Grace sees everyone, all_students, and Beta — never all_staff, Alpha, or Robotics.
    const graceList = (await listAnnouncements(graceClient, { supabase: fx.db })).filter((a) => ourIds.has(a.id));
    expect(graceList.map((a) => a.id)).toEqual([aBeta.id, aStudents.id, aEveryone.id]);

    // Waiting-room roles see nothing.
    expect(await listAnnouncements(pendingClient, { supabase: fx.db })).toEqual([]);
    expect(await listAnnouncements(unlinkedClient, { supabase: fx.db })).toEqual([]);
    expect(await listAnnouncements(inactiveClient, { supabase: fx.db })).toEqual([]);

    // Student cannot post an announcement (RLS denial -> UserError("errors.forbidden")).
    await expect(
      createAnnouncement(adaClient, {
        title: "Unauthorised",
        body: "Should fail",
        audienceType: "everyone",
        groupId: null,
      }),
    ).rejects.toThrow(UserError);
  });

  it("reflects live Group/Club membership changes immediately and falls back when author is deleted", async () => {
    // Create a disposable staff user outside `fx.staff()` so deleting them inside the test does
    // not trip `fx`'s afterAll cleanup.
    const email = `int-del-${randomUUID()}@example.test`;
    const password = randomUUID();
    const { data: createdUser, error: createErr } = await fx.db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: "Temporary Staff" },
    });
    if (createErr || !createdUser.user) throw new Error(`Disposable staff failed: ${createErr?.message}`);
    const tempStaff = { id: createdUser.user.id, email, password };
    await fx.db.from("profiles").update({ role: "staff", full_name: "Temporary Staff" }).eq("id", tempStaff.id);
    let tempStaffDeleted = false;

    try {
      const tempStaffClient = await signIn(tempStaff);

      const student = await fx.student({ firstName: "Linus" });
      const studentUser = await fx.studentAccount(student.id);
      const studentClient = await signIn(studentUser);

      const club = await fx.club("AnnLiveClub", []);

      const ann = await createAnnouncement(tempStaffClient, {
        title: "Live club notice",
        body: "Welcome new members.",
        audienceType: "group",
        groupId: club.id,
      });
      createdAnnouncementIds.push(ann.id);

      // Before joining: Student does NOT see the club announcement.
      expect((await listAnnouncements(studentClient, { supabase: fx.db })).some((a) => a.id === ann.id)).toBe(false);

      // Join club -> immediately visible!
      await fx.db.from("group_members").insert({ group_id: club.id, group_kind: "club", student_id: student.id });
      const whileMember = (await listAnnouncements(studentClient, { supabase: fx.db })).find((a) => a.id === ann.id);
      expect(whileMember?.title).toBe("Live club notice");
      expect(whileMember?.authorName).toBe("Temporary Staff");

      // Delete the author's auth account -> created_by becomes NULL, authorName resolves to null cleanly.
      const { error: delErr } = await fx.db.auth.admin.deleteUser(tempStaff.id);
      expect(delErr).toBeNull();
      tempStaffDeleted = true;

      const afterAuthorDeleted = (await listAnnouncements(studentClient, { supabase: fx.db })).find(
        (a) => a.id === ann.id,
      );
      expect(afterAuthorDeleted?.authorName).toBeNull();

      // Leave club -> immediately hidden!
      await fx.db.from("group_members").delete().eq("group_id", club.id).eq("student_id", student.id);
      expect((await listAnnouncements(studentClient, { supabase: fx.db })).some((a) => a.id === ann.id)).toBe(false);
    } finally {
      if (!tempStaffDeleted) {
        await fx.db.auth.admin.deleteUser(tempStaff.id);
      }
    }
  });

  it("edits an announcement in place by another staff member or admin without re-notifying, and denies students", async () => {
    const author = await fx.staff();
    const otherStaff = await fx.staff();
    const admin = await fx.admin();
    const student = await fx.student({ firstName: "Marie" });
    const studentUser = await fx.studentAccount(student.id);

    await fx.db.from("profiles").update({ full_name: "Ms. Curie" }).eq("id", author.id);

    const authorClient = await signIn(author);
    const otherStaffClient = await signIn(otherStaff);
    const adminClient = await signIn(admin);
    const studentClient = await signIn(studentUser);

    const ann = await createAnnouncement(authorClient, {
      title: "Original title",
      body: "Original body.",
      audienceType: "everyone",
      groupId: null,
    });
    createdAnnouncementIds.push(ann.id);

    const recipients = [author.id, otherStaff.id, admin.id, studentUser.id];
    const { count: beforeNotifCount } = await fx.db
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .in("user_id", recipients);

    // Another staff member (not original author) can edit the announcement in place.
    const edited = await updateAnnouncement(otherStaffClient, ann.id, {
      title: "  Revised title  ",
      body: "First line\r\nSecond line  ",
    });

    expect(edited.title).toBe("Revised title");
    expect(edited.body).toBe("First line\nSecond line");
    expect(edited.audience_type).toBe("everyone");
    expect(edited.group_id).toBeNull();
    expect(edited.created_by).toBe(author.id);
    expect(edited.updated_by).toBe(otherStaff.id);
    expect(edited.created_at).toBe(ann.created_at);
    expect(Date.parse(edited.updated_at)).toBeGreaterThan(Date.parse(edited.created_at));

    // Editing must NOT send any new Notification.
    const { count: afterNotifCount } = await fx.db
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .in("user_id", recipients);
    expect(afterNotifCount).toBe(beforeNotifCount);

    // Both Staff and Student accounts see the revised text, original author, and updatedAt > createdAt.
    for (const viewer of [otherStaffClient, studentClient]) {
      const view = (await listAnnouncements(viewer, { supabase: fx.db })).find((a) => a.id === ann.id);
      expect(view).toMatchObject({
        id: ann.id,
        title: "Revised title",
        body: "First line\nSecond line",
        authorName: "Ms. Curie",
      });
      expect(Date.parse(view!.updatedAt)).toBeGreaterThan(Date.parse(view!.createdAt));
    }

    // Admin can also edit any announcement.
    const adminEdited = await updateAnnouncement(adminClient, ann.id, {
      title: "Admin revised title",
      body: "Admin revised body.",
    });
    expect(adminEdited.created_by).toBe(author.id);
    expect(adminEdited.updated_by).toBe(admin.id);

    // Validation & missing row errors throw UserError.
    await expect(
      updateAnnouncement(otherStaffClient, ann.id, { title: "   ", body: "Valid" }),
    ).rejects.toThrow(UserError);
    await expect(
      updateAnnouncement(otherStaffClient, 999_999_999, { title: "Valid", body: "Valid" }),
    ).rejects.toThrow(UserError);

    // Student cannot edit any announcement; row stays untouched.
    await expect(
      updateAnnouncement(studentClient, ann.id, { title: "Student edit", body: "Nope" }),
    ).rejects.toThrow(UserError);

    const stillAdminEdited = (await listAnnouncements(otherStaffClient, { supabase: fx.db })).find(
      (a) => a.id === ann.id,
    );
    expect(stillAdminEdited?.title).toBe("Admin revised title");
  });

  it("removes announcements by another staff member or admin and denies deletion to students", async () => {
    const author = await fx.staff();
    const otherStaff = await fx.staff();
    const admin = await fx.admin();
    const student = await fx.student({ firstName: "Nikola" });
    const studentUser = await fx.studentAccount(student.id);
    const group = await fx.group("AnnDeleteGroup", [student.id]);

    const authorClient = await signIn(author);
    const otherStaffClient = await signIn(otherStaff);
    const adminClient = await signIn(admin);
    const studentClient = await signIn(studentUser);

    const annEveryone = await createAnnouncement(authorClient, {
      title: "To be removed by staff",
      body: "Temporary notice.",
      audienceType: "everyone",
      groupId: null,
    });
    createdAnnouncementIds.push(annEveryone.id);

    const annGroup = await createAnnouncement(authorClient, {
      title: "To be removed by admin",
      body: "Group notice.",
      audienceType: "group",
      groupId: group.id,
    });
    createdAnnouncementIds.push(annGroup.id);

    // Student cannot remove either announcement.
    await expect(deleteAnnouncement(studentClient, annEveryone.id)).rejects.toThrow(UserError);
    await expect(deleteAnnouncement(studentClient, annGroup.id)).rejects.toThrow(UserError);

    expect((await listAnnouncements(studentClient, { supabase: fx.db })).some((a) => a.id === annEveryone.id)).toBe(
      true,
    );

    // Another staff member (not original author) can remove an announcement.
    await deleteAnnouncement(otherStaffClient, annEveryone.id);
    expect((await listAnnouncements(authorClient, { supabase: fx.db })).some((a) => a.id === annEveryone.id)).toBe(
      false,
    );
    expect((await listAnnouncements(studentClient, { supabase: fx.db })).some((a) => a.id === annEveryone.id)).toBe(
      false,
    );

    // Admin can remove an announcement authored by staff.
    await deleteAnnouncement(adminClient, annGroup.id);
    expect((await listAnnouncements(authorClient, { supabase: fx.db })).some((a) => a.id === annGroup.id)).toBe(false);
    expect((await listAnnouncements(studentClient, { supabase: fx.db })).some((a) => a.id === annGroup.id)).toBe(false);

    // Deleting an already-removed announcement throws UserError.
    await expect(deleteAnnouncement(otherStaffClient, annEveryone.id)).rejects.toThrow(UserError);
  });
});
