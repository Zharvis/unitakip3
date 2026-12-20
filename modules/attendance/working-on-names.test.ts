import { describe, expect, test } from "vitest";
import { namesWorkingOn } from "./working-on-names";

describe("namesWorkingOn", () => {
  const compare = new Intl.Collator("tr").compare;
  const person = (userId: string, name: string) => ({ userId, name });

  test.each([
    { when: "nobody", people: [], names: [] },
    { when: "one", people: [person("u1", "Ayşe")], names: ["Ayşe"] },
    {
      when: "several, by name",
      people: [person("u1", "Zeynep"), person("u2", "Çağla"), person("u3", "Ali")],
      names: ["Ali", "Çağla", "Zeynep"],
    },
    { when: "the same name twice, both", people: [person("u2", "Ali"), person("u1", "Ali")], names: ["Ali", "Ali"] },
    { when: "a nameless account, skipped", people: [person("u1", ""), person("u2", "Ali")], names: ["Ali"] },
    {
      when: "the same person on several Roll calls, once",
      people: [person("u1", "Ali"), person("u2", "Zeynep"), person("u1", "Ali")],
      names: ["Ali", "Zeynep"],
    },
  ])("$when", ({ people, names }) => {
    expect(namesWorkingOn(people, compare)).toEqual(names);
  });
});
