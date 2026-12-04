import { describe, expect, it } from "vitest";
import { sectionStudentRows, type StudentSectionGroup } from "@/modules/schedules/student-rows";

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
    uniPlanChangedAt?: string | null;
  } = {},
) {
  return {
    id,
    name,
    is_active: opts.is_active ?? true,
    groups: opts.groups ?? [],
    uniPlanChangedAt: opts.uniPlanChangedAt ?? null,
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
      null,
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

    const sections = sectionStudentRows([inactiveAda, activeZoe, activeCan, inactiveBerk], [GROUP_A], null, compare);

    expect(sections).toEqual([
      { group: GROUP_A, students: [activeCan, activeZoe, inactiveAda, inactiveBerk] },
    ]);
  });

  it("sorts by uniPlanChangedAt within each Group section, treating never as oldest", () => {
    const never = student(1, "Zeynep Kaya", { groups: [GROUP_A], uniPlanChangedAt: null });
    const older = student(2, "Berk Yilmaz", { groups: [GROUP_A], uniPlanChangedAt: "2026-01-01T10:00:00Z" });
    const newer = student(3, "Ali Demir", { groups: [GROUP_A], uniPlanChangedAt: "2026-06-01T10:00:00Z" });
    const bOlder = student(4, "Deniz Ak", { groups: [GROUP_B], uniPlanChangedAt: "2026-02-01T10:00:00Z" });
    const bNewer = student(5, "Can Arslan", { groups: [GROUP_B], uniPlanChangedAt: "2026-05-01T10:00:00Z" });

    const asc = sectionStudentRows([newer, older, never, bNewer, bOlder], [GROUP_A, GROUP_B], "asc", compare);
    expect(asc).toEqual([
      { group: GROUP_A, students: [never, older, newer] },
      { group: GROUP_B, students: [bOlder, bNewer] },
    ]);

    const desc = sectionStudentRows([newer, older, never, bNewer, bOlder], [GROUP_A, GROUP_B], "desc", compare);
    expect(desc).toEqual([
      { group: GROUP_A, students: [newer, older, never] },
      { group: GROUP_B, students: [bNewer, bOlder] },
    ]);
  });
});
