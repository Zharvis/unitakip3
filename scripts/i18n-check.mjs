#!/usr/bin/env node
// Checks every locales/<code>/messages.json against the source language (locales/en):
//   error   – a key the app doesn't use, invalid ICU syntax, placeholders/tags that differ, or a
//             term the locale's copy rules replace (TERMS below; docs/copy.md explains them)
//   warning – a missing key (it falls back along the locale's fallback chain)
// Usage: pnpm i18n:check [--strict]   (--strict turns missing keys into errors)

import fs from "node:fs";
import path from "node:path";
import { IntlMessageFormat } from "intl-messageformat";

const SOURCE = "en";

// Words a locale's copy replaces, matched at the start of a word (so suffixes count) in the
// locale's lower case; `whole` also requires the word to end there. docs/copy.md is the why.
const TERMS = {
  tr: [
    { word: "istisna", use: "İzin" },
    { word: "tek seferlik kayıt", use: "İzin" },
    { word: "kulüp", use: "Birim" },
    { word: "kulüb", use: "Birim" },
    { word: "öğrenci", use: "talebe" },
    { word: "yayınla", use: "yayımla" },
    { word: "özel görev", use: "başkan" },
    ...["sen", "seni", "sana", "senin", "sende", "senden"].map((word) => ({ word, whole: true, use: "the formal siz" })),
  ],
};

/** The replaced terms `message` uses in locale `code`, e.g. [{ word: "kulüp", use: "Birim" }]. */
function replacedTerms(message, code) {
  const text = message.toLocaleLowerCase(code);
  return (TERMS[code] ?? []).filter(({ word, whole }) =>
    new RegExp(`(?<!\\p{L})${word}${whole ? "(?!\\p{L})" : ""}`, "u").test(text),
  );
}
const dir = path.join(process.cwd(), "locales");
const strict = process.argv.includes("--strict");

const flatten = (obj, prefix = "") =>
  Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]],
  );

/** Names of every {argument} and <tag> in a message, e.g. ["count", "link"]. */
function argNames(message, locale) {
  const names = new Set();
  const walk = (nodes) => {
    for (const n of nodes) {
      if (n.type !== 0 && n.type !== 7 && n.value) names.add(n.value); // 0 = literal, 7 = "#"
      if (n.children) walk(n.children);
      if (n.options) for (const o of Object.values(n.options)) walk(o.value);
    }
  };
  walk(new IntlMessageFormat(message, locale).getAst());
  return [...names].sort().join(",");
}

const read = (code) => {
  const file = path.join(dir, code, "messages.json");
  return fs.existsSync(file) ? Object.fromEntries(flatten(JSON.parse(fs.readFileSync(file, "utf8")))) : null;
};

const source = read(SOURCE);
let errors = 0;
let warnings = 0;

for (const code of fs.readdirSync(dir).filter((c) => fs.existsSync(path.join(dir, c, "locale.json"))).sort()) {
  const messages = read(code);
  const problems = [];
  if (!messages) {
    console.log(`${code}: no messages.json (all messages come from its fallback)`);
    continue;
  }
  for (const [key, value] of Object.entries(messages)) {
    if (!(key in source)) {
      problems.push(["error", `unknown key "${key}"`]);
      continue;
    }
    if (typeof value !== "string") {
      problems.push(["error", `"${key}" must be a string`]);
      continue;
    }
    try {
      const got = argNames(value, code);
      const want = argNames(source[key], SOURCE);
      if (got !== want) problems.push(["error", `"${key}" uses {${got}} but ${SOURCE} uses {${want}}`]);
    } catch (e) {
      problems.push(["error", `"${key}" is not valid ICU MessageFormat: ${e.message}`]);
    }
    for (const { word, use } of replacedTerms(value, code)) problems.push(["error", `"${key}" says "${word}": use ${use}`]);
  }
  const missing = Object.keys(source).filter((k) => !(k in messages));
  for (const key of missing) problems.push([strict ? "error" : "warning", `missing "${key}"`]);

  const e = problems.filter((p) => p[0] === "error").length;
  errors += e;
  warnings += problems.length - e;
  console.log(`${code}: ${Object.keys(messages).length}/${Object.keys(source).length} messages${problems.length ? "" : " ✓"}`);
  for (const [level, text] of problems) console.log(`  ${level}: ${text}`);
}

console.log(`\n${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
