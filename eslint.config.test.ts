// The Module boundaries (ADR 0004) as lint holds them: ESLint's API runs the project's config on
// in-memory files, so a case needs no file on disk.
import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: path.resolve(import.meta.dirname) });

/** The boundary errors for a file at `file` (from the project root) that imports `from`. */
async function boundaryErrors(file: string, from: string) {
  const [result] = await eslint.lintText(`import { x } from "${from}";\nexport const y = x;\n`, {
    filePath: path.resolve(import.meta.dirname, file),
  });
  return result.messages.filter((m) => m.ruleId === "no-restricted-imports");
}

describe("Module boundaries", { timeout: 60_000 }, () => {
  it("rejects shared library code importing a Module", async () => {
    expect(await boundaryErrors("lib/example.ts", "@/modules/schedules")).toHaveLength(1);
    expect(await boundaryErrors("lib/example.ts", "@/modules/schedules/board")).toHaveLength(1);
  });

  it("rejects a shared component importing a Module", async () => {
    expect(await boundaryErrors("components/example.tsx", "@/modules/schedules")).toHaveLength(1);
    expect(await boundaryErrors("components/example.tsx", "@/modules/schedules/components/weekly-plan")).toHaveLength(1);
  });

  it("lets a Core page read Modules only through the registry", async () => {
    expect(await boundaryErrors("app/[lang]/(staff)/(core)/settings/page.tsx", "@/modules/registry")).toHaveLength(0);
    expect(await boundaryErrors("app/[lang]/(staff)/(core)/settings/page.tsx", "@/modules/schedules")).toHaveLength(1);
    expect(await boundaryErrors("app/[lang]/(staff)/(core)/settings/page.tsx", "@/modules/schedules/holiday")).toHaveLength(1);
    expect(await boundaryErrors("app/[lang]/(student)/(core)/me/page.tsx", "@/modules/schedules")).toHaveLength(1);
  });

  it("lets app code outside every Module's route group read Modules only through the registry", async () => {
    for (const file of ["app/[lang]/(staff)/layout.tsx", "app/[lang]/(staff)/(core)/home/page.tsx", "app/[lang]/page.tsx", "proxy.ts", "utils/example.ts"]) {
      expect(await boundaryErrors(file, "@/modules/registry"), file).toHaveLength(0);
      expect(await boundaryErrors(file, "@/modules/schedules"), file).toHaveLength(1);
      expect(await boundaryErrors(file, "@/modules/schedules/board"), file).toHaveLength(1);
    }
  });

  it("gives a page a Module's internals by its route group, not by its URL segments", async () => {
    // A Core page at a segment Schedules also uses is still a Core page.
    expect(await boundaryErrors("app/[lang]/(staff)/(core)/board/page.tsx", "@/modules/schedules/board")).toHaveLength(1);
    expect(await boundaryErrors("app/[lang]/(staff)/(core)/students/page.tsx", "@/modules/schedules")).toHaveLength(1);
    // A Schedules page under any segment is Schedules'.
    expect(await boundaryErrors("app/[lang]/(staff)/(schedules)/new-page/page.tsx", "@/modules/schedules/board")).toHaveLength(0);
    expect(await boundaryErrors("app/[lang]/(student)/(schedules)/me/week/page.tsx", "@/modules/schedules/uni-plan")).toHaveLength(0);
    expect(await boundaryErrors("app/[lang]/(staff)/(schedules)/board/page.tsx", "@/modules/schedules")).toHaveLength(0);
    // So is a Route Handler in its group outside app/[lang], and it gets no other Module's internals.
    expect(await boundaryErrors("app/api/(attendance)/attendance/roll-calls/[id]/route.ts", "@/modules/attendance/poll-server")).toHaveLength(0);
    expect(await boundaryErrors("app/api/(attendance)/attendance/roll-calls/[id]/route.ts", "@/modules/schedules/board")).toHaveLength(1);
    expect(await boundaryErrors("app/api/notifications/unread-count/route.ts", "@/modules/attendance/poll-server")).toHaveLength(1);
  });

  it("holds the Roster's pages to the Core's rule, and leaves the plan editors under their URLs to Schedules", async () => {
    for (const file of [
      "app/[lang]/(staff)/(core)/students/page.tsx",
      "app/[lang]/(staff)/(core)/students/[id]/page.tsx",
      "app/[lang]/(staff)/(core)/groups/group-detail.tsx",
      "app/[lang]/(staff)/(core)/clubs/[id]/page.tsx",
    ]) {
      expect(await boundaryErrors(file, "@/modules/schedules"), file).toHaveLength(1);
      expect(await boundaryErrors(file, "@/modules/schedules/uni-plan"), file).toHaveLength(1);
      expect(await boundaryErrors(file, "@/modules/registry"), file).toHaveLength(0);
    }
    for (const file of [
      "app/[lang]/(staff)/(schedules)/students/[id]/plan/page.tsx",
      "app/[lang]/(staff)/(schedules)/groups/[id]/plan/page.tsx",
      "app/[lang]/(staff)/(schedules)/clubs/[id]/plan/page.tsx",
    ]) {
      expect(await boundaryErrors(file, "@/modules/schedules/uni-plan"), file).toHaveLength(0);
      expect(await boundaryErrors(file, "@/modules/schedules/group-plan"), file).toHaveLength(0);
    }
  });

  it("rejects a Module importing past another Module's entry", async () => {
    expect(await boundaryErrors("modules/attendance/example.ts", "@/modules/schedules/board")).toHaveLength(1);
    expect(await boundaryErrors("modules/attendance/example.ts", "@/modules/schedules")).toHaveLength(0);
  });

  it("lets the registry, and nothing else, import every Module's manifest and entry", async () => {
    expect(await boundaryErrors("modules/registry.ts", "@/modules/schedules/manifest")).toHaveLength(0);
    expect(await boundaryErrors("modules/registry.ts", "@/modules/schedules")).toHaveLength(0);
    expect(await boundaryErrors("modules/registry.ts", "@/modules/schedules/board")).toHaveLength(1);
    expect(await boundaryErrors("app/[lang]/(staff)/layout.tsx", "@/modules/schedules/manifest")).toHaveLength(1);
    expect(await boundaryErrors("modules/attendance/example.ts", "@/modules/schedules/manifest")).toHaveLength(1);
    expect(await boundaryErrors("app/[lang]/(staff)/layout.tsx", "@/modules/registry")).toHaveLength(0);
    expect(await boundaryErrors("components/example.tsx", "@/modules/registry")).toHaveLength(1);
  });

  it("lets a Module import its own internals, from its code and its pages", async () => {
    expect(await boundaryErrors("modules/schedules/example.ts", "@/modules/schedules/board")).toHaveLength(0);
    expect(await boundaryErrors("app/[lang]/(staff)/(schedules)/board/page.tsx", "@/modules/schedules/board-rooms")).toHaveLength(0);
  });
});

describe("Locale formatting", { timeout: 60_000 }, () => {
  /** The restricted-syntax errors for `code` in a file at `file` (from the project root). */
  async function formatErrors(file: string, code: string) {
    const [result] = await eslint.lintText(code, { filePath: path.resolve(import.meta.dirname, file) });
    return result.messages.filter((m) => m.ruleId === "no-restricted-syntax");
  }

  it.each([
    ["a list", "export const s = (l: string) => new Intl.ListFormat(l).format([]);"],
    ["a locale's collator", "export const c = (l: string) => new Intl.Collator(l).compare;"],
  ])("rejects building %s outside lib/i18n", async (_, code) => {
    expect(await formatErrors("modules/duties/example.ts", code)).toHaveLength(1);
    expect(await formatErrors("app/[lang]/(staff)/example.tsx", code)).toHaveLength(1);
    expect(await formatErrors("lib/i18n/example.ts", code)).toHaveLength(0);
  });

  it("allows a collator fixed to one locale, for an order that must not change with the language", async () => {
    expect(await formatErrors("modules/duties/example.ts", 'export const c = new Intl.Collator("en-US").compare;')).toHaveLength(0);
  });
});
