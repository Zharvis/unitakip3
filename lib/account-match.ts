import { foldForSearch } from "./search";

export type MatchAccount = { id: string; fullName: string | null; email: string };
export type MatchStudent = { id: number; first: string; last: string };

/** Name parts as folded words, sorted, so word order and accents don't matter. */
const words = (text: string) =>
  foldForSearch(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .sort()
    .join(" ");

/** The local part of an email as bare letters: "mehmet.kaya.2007@…" → "mehmetkaya". */
const emailKey = (email: string) => foldForSearch(email.split("@")[0] ?? "").replace(/[^a-z]/g, "");

/**
 * Suggests the Student a new sign-in probably belongs to, so the admin confirms a match instead of
 * hunting for it in a list. A Google account matches a Student when its name has the same words as
 * the Student's first and last name, or its email's local part spells first+last (either order).
 * Only unambiguous matches count: an account matching two Students, or a Student matched by two
 * accounts, gets no suggestion. Returns account id → Student id.
 */
export function suggestStudentLinks(accounts: MatchAccount[], students: MatchStudent[]): Map<string, number> {
  const keyed = students.map((s) => {
    const first = foldForSearch(s.first).replace(/[^a-z]/g, "");
    const last = foldForSearch(s.last).replace(/[^a-z]/g, "");
    return { id: s.id, name: words(`${s.first} ${s.last}`), mails: new Set([first + last, last + first]) };
  });

  const found = new Map<string, number>();
  const claims = new Map<number, number>();
  for (const a of accounts) {
    const name = a.fullName ? words(a.fullName) : "";
    const mail = emailKey(a.email);
    const hits = keyed.filter((s) => (name !== "" && s.name === name) || (mail !== "" && s.mails.has(mail)));
    if (hits.length !== 1) continue;
    found.set(a.id, hits[0].id);
    claims.set(hits[0].id, (claims.get(hits[0].id) ?? 0) + 1);
  }
  for (const [account, student] of found) if (claims.get(student) !== 1) found.delete(account);
  return found;
}
