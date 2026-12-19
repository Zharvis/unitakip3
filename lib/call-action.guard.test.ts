// Every Server Action a client component calls goes through callAction (lib/call-action.ts): one
// that gets no answer (offline) then shows as an error instead of replacing the page. This reads
// each "use client" file, finds what it imports from a "use server" file, and fails on a use of it
// that isn't one of the protected ways in.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");
const SCANNED = ["app", "components", "lib", "modules", "utils"];

function isDirective(source: string, directive: "use client" | "use server") {
  const file = ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const first = file.statements[0];
  return !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === directive;
}

const isFunction = (n: ts.Node): n is ts.ArrowFunction | ts.FunctionExpression => ts.isArrowFunction(n) || ts.isFunctionExpression(n);

/** The text of the function this file declares as `name` (a function or a const), if any. */
function localFunction(file: ts.SourceFile, name: string): string | null {
  let found: string | null = null;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(n) && n.name?.text === name) found = n.getText(file);
    else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer && isFunction(n.initializer)) {
      found = n.initializer.getText(file);
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

/**
 * Whether `value` (an action, a bound action, or a function calling one) is handed somewhere that
 * guards it: to callAction, to a helper in this file that hands it to callAction or an ActionForm,
 * or as the `action` of a component (ActionForm and the forms built on it, which call it through
 * callAction). A native `<form action>` is not one: its rejection reaches the error boundary.
 */
function guarded(file: ts.SourceFile, value: ts.Node): boolean {
  // Either side of `a ? b : c`, or in parentheses, goes where the whole does.
  while (
    ts.isParenthesizedExpression(value.parent) ||
    (ts.isConditionalExpression(value.parent) && value.parent.condition !== value)
  ) {
    value = value.parent;
  }
  const parent = value.parent;
  if (ts.isCallExpression(parent) && parent.arguments.includes(value as ts.Expression) && ts.isIdentifier(parent.expression)) {
    const callee = parent.expression.text;
    if (callee === "callAction") return true;
    const helper = localFunction(file, callee) ?? "";
    return helper.includes("callAction(") || helper.includes("<ActionForm");
  }
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent) && parent.parent.name.getText(file) === "action") {
    const element = parent.parent.parent.parent;
    const tag = ts.isJsxOpeningLikeElement(element) ? element.tagName.getText(file) : "";
    return /^[A-Z]/.test(tag);
  }
  return false;
}

/** The uses of `actions` (names imported from "use server" files) in `source` that skip callAction, as `line: name`. */
function unguardedActionUses(source: string, actions: ReadonlySet<string>): string[] {
  const file = ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n)) return;
    if (ts.isIdentifier(n) && actions.has(n.text) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) {
      let value: ts.Node = n;
      const bound =
        ts.isPropertyAccessExpression(n.parent) && n.parent.name.text === "bind" && ts.isCallExpression(n.parent.parent) && n.parent.parent.expression === n.parent;
      if (bound) value = n.parent.parent;
      else if (ts.isCallExpression(n.parent) && n.parent.expression === n) {
        // A call: the function it is made in is what must be handed to a guard.
        let fn: ts.Node | undefined = n.parent;
        while (fn && !isFunction(fn)) fn = fn.parent;
        value = fn ?? n.parent;
      }
      if (!guarded(file, value)) {
        found.push(`${file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1}: ${n.text}`);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

/** The value names a file imports from "use server" files. */
function importedActions(filePath: string, source: string): Set<string> {
  const file = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
  const names = new Set<string>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
    const spec = (statement.moduleSpecifier as ts.StringLiteral).text;
    const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(filePath), spec) : null;
    const target = base && [".ts", ".tsx"].map((ext) => base + ext).find((p) => statSync(p, { throwIfNoEntry: false })?.isFile());
    if (!target || !isDirective(readFileSync(target, "utf8"), "use server")) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) if (!el.isTypeOnly) names.add(el.name.text);
    }
  }
  return names;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [p] : [];
  });
}

describe("unguardedActionUses", () => {
  const actions = new Set(["save", "remove"]);
  test.each([
    ["a call through callAction", "callAction(() => save(1));"],
    ["an awaited call through callAction", "const r = await callAction(async () => await save(1));"],
    ["the action itself given to callAction", "callAction(save);"],
    ["a call through a helper that uses callAction", "function run(c) { return callAction(c); }\nrun(() => save(1));"],
    ["a component's action", "<ActionForm action={save} />;"],
    ["a component's bound action", "<ActionForm action={save.bind(null, 1)} />;"],
    ["a component's action calling one", "<ActionForm action={() => remove()} />;"],
    ["either action of a component", "<EditorForm action={on ? save : remove} />;"],
    ["an action given to a helper rendering an ActionForm", "const ask = (a) => <ActionForm action={a} />;\nask(save);"],
    ["a type", "type R = Awaited<ReturnType<typeof save>>;"],
  ])("accepts %s", (_, source) => {
    expect(unguardedActionUses(source, actions)).toEqual([]);
  });

  test.each([
    ["a direct call", "startTransition(async () => { await save(1); });"],
    ["a call through a helper without callAction", "function run(c) { return c(); }\nrun(() => save(1));"],
    ["a native form's action", "<form action={remove} />;"],
    ["the action handed to another prop", "<Card onSave={save} />;"],
    ["a bound action kept for later", "const s = save.bind(null, 1);"],
  ])("rejects %s", (_, source) => {
    expect(unguardedActionUses(source, actions)).toHaveLength(1);
  });
});

test("client components call Server Actions only through callAction", () => {
  const offenders = SCANNED.flatMap((dir) => sourceFiles(path.join(ROOT, dir))).flatMap((filePath) => {
    const source = readFileSync(filePath, "utf8");
    if (!isDirective(source, "use client")) return [];
    const actions = importedActions(filePath, source);
    if (actions.size === 0) return [];
    return unguardedActionUses(source, actions).map((use) => `${path.relative(ROOT, filePath)}:${use}`);
  });
  expect(offenders).toEqual([]);
});
