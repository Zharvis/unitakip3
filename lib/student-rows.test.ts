import { describe, expect, it } from "vitest";
import type { GroupKind } from "@/lib/group-kind";
import { sectionStudentRows } from "@/lib/student-rows";

type StudentSectionGroup = { id: number; name: string; color: string | null; kind: GroupKind };

const compare = new Intl.Collator("en").compare;

const GROUP_A: StudentSectionGroup = { id: 1, name: "Group A", color: "#111111", kind: "group" };
const GROUP_B: StudentSectionGroup = { id: 2, name: "Group B", color: "#222222", kind: "group" };
const GROUP_EMPTY: StudentSectionGroup = { id: 3, name: "Group C", color: "#333333", kind: "group" };
const CHESS: StudentSectionGroup = { id: 10, name: "Chess", color: "#444444", kind: "club" };

function student(
  id: number,
  name: string,
  opts: {
    groups?: StudentSectionGroup[];
    is_active?: boolean;
  } = {},
) {
  return {
    id,
    name,
    is_active: opts.is_active ?? true,
    groups: opts.groups ?? [],
  };
}

describe("sectionStudentRows", () => {
  it("splits students by Group A–Z, ignores Clubs, puts ungrouped last, and omits empty Groups", () => {
    const zeynep = student(1, "Zeynep Kaya", { groups: [GROUP_B] });
    const ali = student(2, "Ali Demir", { groups: [GROUP_A, CHESS] });
    const can = student(3, "Can Arslan", { groups: [CHESS] });
    const berk = student(4, "Berk Yilmaz", { groups: [GROUP_A] });
    const deniz = student(5, "Deniz Ak", { groups: [] });

    const sections = sectionStudentRows(
      [zeynep, ali, can, berk, deniz],
      [GROUP_B, CHESS, GROUP_EMPTY, GROUP_A],
      compare,
    );

    expect(sections).toEqual([
      { group: GROUP_A, students: [ali, berk] },
      { group: GROUP_B, students: [zeynep] },
      { group: null, students: [can, deniz] },
    ]);
  });

  it("places active students before inactive students inside each Group section, each A–Z", () => {
    const inactiveAda = student(1, "Ada Alpha", { groups: [GROUP_A], is_active: false });
    const activeZoe = student(2, "Zoe Beta", { groups: [GROUP_A], is_active: true });
    const activeCan = student(3, "Can Gamma", { groups: [GROUP_A], is_active: true });
    const inactiveBerk = student(4, "Berk Delta", { groups: [GROUP_A], is_active: false });

    const sections = sectionStudentRows([inactiveAda, activeZoe, activeCan, inactiveBerk], [GROUP_A], compare);

    expect(sections).toEqual([
      { group: GROUP_A, students: [activeCan, activeZoe, inactiveAda, inactiveBerk] },
    ]);
  });
});
