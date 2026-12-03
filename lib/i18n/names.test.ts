import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { discoverLocales } from "@/lib/i18n/discover";

// A person's name always reads "Firstname Lastname", in every language and on every screen.
const dir = path.join(process.cwd(), "locales");

/** Every message in a locale that places both a first and a last name, keyed by its dotted path. */
function nameMessages(code: string): [string, string][] {
  const out: [string, string][] = [];
  const walk = (node: unknown, key: string) => {
    if (typeof node === "string") {
      if (node.includes("{first}") && node.includes("{last}")) out.push([key, node]);
    } else if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) walk(v, key ? `${key}.${k}` : k);
    }
  };
  walk(JSON.parse(fs.readFileSync(path.join(dir, code, "messages.json"), "utf8")), "");
  return out;
}

describe("person names", () => {
  for (const code of Object.keys(discoverLocales(dir).locales)) {
    it(`put the first name before the last name in ${code}`, () => {
      const messages = nameMessages(code);
      expect(messages.length).toBeGreaterThan(0);
      const lastFirst = messages.filter(([, m]) => m.indexOf("{last}") < m.indexOf("{first}"));
      expect(lastFirst).toEqual([]);
    });
  }
});
