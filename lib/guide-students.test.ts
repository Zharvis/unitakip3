import { describe, expect, it } from "vitest";
import { guideStudentSections } from "@/lib/guide-students";

// The guide lists the active students under their Group (a student has at most one; Clubs don't
// count), Groups A–Z and each Group's students A–Z.
const compare = new Intl.Collator("en").compare;

const STUDY_B = { id: 1, name: "Study hall B" };
const STUDY_A = { id: 2, name: "Study hall A" };

const student = (name: string, groupId: number | null) => ({ name, groupId });

describe("guideStudentSections", () => {
  it("lists the Groups A–Z, each with its students A–Z", () => {
    const sections = guideStudentSections(
      [student("Zeynep Kaya", 1), student("Ali Demir", 2), student("Can Arslan", 1), student("Berk Yılmaz", 2)],
      [STUDY_B, STUDY_A],
      compare,
    );
    expect(sections).toEqual([
      { group: STUDY_A, students: [student("Ali Demir", 2), student("Berk Yılmaz", 2)] },
      { group: STUDY_B, students: [student("Can Arslan", 1), student("Zeynep Kaya", 1)] },
    ]);
  });

  it("puts the students with no Group last, A–Z, in a section with no Group", () => {
    const sections = guideStudentSections(
      [student("Zeynep Kaya", null), student("Can Arslan", 2), student("Ali Demir", null)],
      [STUDY_A],
      compare,
    );
    expect(sections).toEqual([
      { group: STUDY_A, students: [student("Can Arslan", 2)] },
      { group: null, students: [student("Ali Demir", null), student("Zeynep Kaya", null)] },
    ]);
  });

  it("leaves out a Group with no students listed", () => {
    expect(guideStudentSections([student("Ali Demir", 2)], [STUDY_A, STUDY_B], compare)).toEqual([
      { group: STUDY_A, students: [student("Ali Demir", 2)] },
    ]);
  });

  it("lists nothing when there are no students", () => {
    expect(guideStudentSections([], [STUDY_A], compare)).toEqual([]);
  });
});
