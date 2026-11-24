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

  it("lets a Core page use a Module through its entry, and nothing past it", async () => {
    expect(await boundaryErrors("app/[lang]/(staff)/(core)/settings/page.tsx", "@/modules/schedules")).toHaveLength(0);
    expect(await boundaryErrors("app/[lang]/(staff)/(core)/settings/page.tsx", "@/modules/schedules/holiday")).toHaveLength(1);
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
