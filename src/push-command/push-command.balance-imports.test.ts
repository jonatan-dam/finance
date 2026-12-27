// T114 push command: the field `stdoutIsTerminal`, and what the module takes from src/reconcile (src/push-command/SPEC.md
// § Public API, § Imports and disk; acceptance criterion BA12). Checked statically over the module's source files. The
// list of allowed index files is in push-command.exports.test.ts.
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { moduleSources } from "../../tests/helpers/boundaries.js";

/** Every node of the module's source files. */
function allNodes(): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  for (const { file, text } of moduleSources("push-command"))
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return nodes;
}

describe("BA10 the interface", () => {
  it("PushCommandIo has the field stdoutIsTerminal, and it is not optional", () => {
    const optional = allNodes()
      .filter(ts.isPropertySignature)
      .filter((field) => field.name.getText() === "stdoutIsTerminal")
      .map((field) => field.questionToken !== undefined);
    expect(optional).toEqual([false]);
  });
});

describe("BA12 from src/reconcile the module takes two values", () => {
  const isReconcile = (node: ts.Node | undefined): boolean =>
    node !== undefined && ts.isStringLiteralLike(node) && /^\.\.\/reconcile(\/|$)/.test(node.text);

  /** The values that a node takes from src/reconcile; "*" where that could be any value. */
  function valuesOf(node: ts.Node): string[] {
    if (ts.isCallExpression(node)) return isReconcile(node.arguments[0]) ? ["*"] : [];
    if (ts.isExportDeclaration(node))
      return isReconcile(node.moduleSpecifier) && !node.isTypeOnly ? ["*"] : [];
    if (!ts.isImportDeclaration(node) || !isReconcile(node.moduleSpecifier)) return [];
    const clause = node.importClause;
    if (clause?.phaseModifier === ts.SyntaxKind.TypeKeyword) return [];
    const bindings = clause?.namedBindings;
    if (clause?.name !== undefined || bindings === undefined || !ts.isNamedImports(bindings))
      return ["*"];
    return bindings.elements
      .filter((e) => !e.isTypeOnly)
      .map((e) => (e.propertyName ?? e.name).text);
  }

  it("only readStoredBalances and checkActualBalance", () => {
    const values = new Set(allNodes().flatMap(valuesOf));
    expect([...values].sort()).toEqual(["checkActualBalance", "readStoredBalances"]);
  });
});
