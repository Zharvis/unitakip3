// Parses a pasted list of students (one per line) for bulk creation. Shared by the client
// preview and the server action, so both read the list the same way.
//
// Each line is one of:
//   "First<TAB>Last"   – two spreadsheet columns (extra columns are ignored)
//   "Last, First"      – a comma separates the last name from the first name(s)
//   "First Middle Last" – otherwise the last word is the last name
// Blank lines are skipped, and list markers such as "1." or "-" are stripped.

export const MAX_BULK_STUDENTS = 500;

export type ParsedStudent = { line: number; first_name: string; last_name: string };

export type ParsedStudentList = {
  students: ParsedStudent[];
  /** 1-based line numbers that couldn't be read as a name. */
  invalid: number[];
  /** Lines that repeat an earlier line of the same list. */
  repeated: number[];
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function parseLine(raw: string): { first_name: string; last_name: string } | null {
  if (raw.includes("\t")) {
    const cells = raw.split("\t").map(clean).filter(Boolean);
    return cells.length >= 2 ? { first_name: cells[0], last_name: cells[1] } : null;
  }
  const line = clean(raw).replace(/^(\d+[.)]|[-*•])\s+/, "");
  const comma = line.indexOf(",");
  if (comma !== -1) {
    const last = clean(line.slice(0, comma));
    const first = clean(line.slice(comma + 1));
    return first && last && !first.includes(",") ? { first_name: first, last_name: last } : null;
  }
  const words = line.split(" ");
  if (words.length < 2) return null;
  return { first_name: words.slice(0, -1).join(" "), last_name: words[words.length - 1] };
}

/** Case-insensitive identity of a name, for spotting duplicates. */
export function nameKey(first: string, last: string) {
  return `${clean(first).toLocaleLowerCase()}\u0000${clean(last).toLocaleLowerCase()}`;
}

export function parseStudentList(text: string): ParsedStudentList {
  const result: ParsedStudentList = { students: [], invalid: [], repeated: [] };
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    if (raw.trim() === "") return;
    const line = i + 1;
    const name = parseLine(raw);
    if (!name) return void result.invalid.push(line);
    const key = nameKey(name.first_name, name.last_name);
    if (seen.has(key)) return void result.repeated.push(line);
    seen.add(key);
    result.students.push({ line, ...name });
  });
  return result;
}
