// T041 planner-web: static tests for the generated client files (src/planner-web/SPEC.md § Interactive
// pages, criteria W47 and W48). The committed client-files.ts must equal what the generator gives for
// client/, every entry must parse as an ES module, and neither the sources nor the generated JavaScript may
// use a forbidden token. The tests write no file and run none of the scripts.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { CLIENT_FILES } from "./client-files.js";

const DIR = import.meta.dirname;
const CLIENT_DIR = join(DIR, "client");
const COMMITTED_PATH = join(DIR, "client-files.ts");

// Read before the generator loads: a static import is hoisted, so a generator that wrote on import would
// repair the drift before the comparison.
const committed = readFileSync(COMMITTED_PATH, "utf8");
const committedMtime = statSync(COMMITTED_PATH, { bigint: true }).mtimeNs;
const { buildClientFiles, readClientSources } = await import("./build-client.js");

/** The `.ts` files in client/, listed here and not by the generator. */
function clientSourceNames(): string[] {
  return readdirSync(CLIENT_DIR)
    .filter((name) => name.endsWith(".ts"))
    .sort();
}

/** The parse error of `js` as an ES module, or null. Nothing is executed. */
function parseError(js: string): string | null {
  const run = spawnSync(process.execPath, ["--input-type=module", "--check"], {
    input: js,
    encoding: "utf8",
  });
  if (run.error) throw run.error;
  return run.status === 0 ? null : run.stderr;
}

// W48 text rules, matched on the raw text with comments included.
const SUBSTRINGS = [
  "innerHTML",
  "outerHTML",
  "insertAdjacentHTML",
  "document.write",
  "eval",
  ".style",
  '"style"',
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "XMLHttpRequest",
  "WebSocket",
  "sendBeacon",
  "postMessage",
  "import(",
  "location",
  ".submit(",
  "https:",
] as const;
const FUNCTION_WORD = /\bFunction\b/;
const ON_NAME = /^on[a-z]/;

function unparen(node: ts.Expression): ts.Expression {
  let current = node;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  return current;
}

/** The `<file>: <token>` line for each W48 rule that `text` breaks. */
function findings(file: string, text: string): string[] {
  const found: string[] = [];
  for (const token of SUBSTRINGS) if (text.includes(token)) found.push(`${file}: ${token}`);
  if (FUNCTION_WORD.test(text)) found.push(`${file}: Function`);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2024, true);
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      const left = unparen(node.left);
      const name = ts.isPropertyAccessExpression(left)
        ? left.name.text
        : ts.isElementAccessExpression(left) && ts.isStringLiteralLike(left.argumentExpression)
          ? left.argumentExpression.text
          : null;
      if (name !== null && ON_NAME.test(name)) found.push(`${file}: assignment to ${name}`);
    }
    if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) && node.text.startsWith("//"))
      found.push(`${file}: string starting with //`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("W47 generated client files", () => {
  it("G1 the committed client-files.ts is what the generator gives", () => {
    expect(
      buildClientFiles(readClientSources()),
      "client-files.ts is out of date with client/: run `pnpm build:client`",
    ).toBe(committed);
  });

  it("G2 the generator is deterministic, in any key order, and writes nothing", () => {
    const sources = readClientSources();
    const reversed = Object.fromEntries(Object.entries(sources).reverse());
    const first = buildClientFiles(sources);
    expect(buildClientFiles(sources)).toBe(first);
    expect(buildClientFiles(reversed)).toBe(first);
    expect(readFileSync(COMMITTED_PATH, "utf8")).toBe(committed);
    expect(statSync(COMMITTED_PATH, { bigint: true }).mtimeNs).toBe(committedMtime);
  });

  it("G3 CLIENT_FILES has one .js entry for each .ts file in client/", () => {
    const names = clientSourceNames();
    expect(names.length).toBeGreaterThan(0);
    expect(Object.keys(CLIENT_FILES).sort()).toEqual(names.map((n) => n.replace(/\.ts$/, ".js")));
  });

  describe("G4 every entry parses as an ES module", () => {
    it.each(Object.entries(CLIENT_FILES))("%s", (name, js) => {
      expect(parseError(js), `CLIENT_FILES["${name}"] does not parse`).toBeNull();
    });

    it("refuses a broken source, and parses as a module", () => {
      expect(parseError("export const a = ;")).not.toBeNull();
      expect(parseError("with (a) b;")).not.toBeNull();
      expect(parseError('import { x } from "./y.js"; export const a = x;')).toBeNull();
    });
  });

  it("G5 package.json has build:client as the SPEC states", () => {
    const pkg = JSON.parse(readFileSync(join(DIR, "..", "..", "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts["build:client"]).toBe("node src/planner-web/build-client.ts");
  });
});

describe("W48 the scanner reports each rule and not its near miss", () => {
  const rows: { rule: string; bad: string; token: string; near: string }[] = [
    ...SUBSTRINGS.map((token) => ({
      rule: token,
      bad: `const a = x${token}y;`,
      token,
      near: "const a = textContent;",
    })),
    {
      rule: "Function",
      bad: "const f = new Function('return 1');",
      token: "Function",
      near: "const isFunction = 1; function g() {}",
    },
    {
      rule: "on assignment",
      bad: "el.onclick = f;",
      token: "assignment to onclick",
      near: "if (el.onclick === null) g();",
    },
    {
      rule: "on assignment, element access",
      bad: 'el["onclick"] = f;',
      token: "assignment to onclick",
      near: 'const a = el["onclick"];',
    },
    {
      rule: "on assignment, compound",
      bad: "el.onclick ||= f;",
      token: "assignment to onclick",
      near: "el.opened = 1; el.onClick = 2;",
    },
    {
      rule: "string //",
      bad: 'const u = "//host/a";',
      token: "string starting with //",
      near: 'const u = "/a//b"; // a comment',
    },
    {
      rule: "template //",
      bad: "const u = `//host/${a}`;",
      token: "string starting with //",
      near: "const u = `/a//${a}`;",
    },
  ];

  it.each(rows)("$rule", ({ bad, token, near }) => {
    expect(findings("synthetic.js", bad)).toContain(`synthetic.js: ${token}`);
    expect(findings("synthetic.js", near)).toEqual([]);
  });

  it("has a row for every rule", () => {
    const covered = new Set(rows.map((r) => r.token));
    for (const token of SUBSTRINGS) expect(covered.has(token)).toBe(true);
    for (const token of ["Function", "assignment to onclick", "string starting with //"])
      expect(covered.has(token)).toBe(true);
  });
});

describe("W48 forbidden tokens in the real files", () => {
  const sources = clientSourceNames().map((name) => ({
    label: `client/${name}`,
    text: readFileSync(join(CLIENT_DIR, name), "utf8"),
  }));
  const generated = Object.entries(CLIENT_FILES).map(([name, text]) => ({
    label: `CLIENT_FILES["${name}"]`,
    text,
  }));

  it("F1 no source and no entry breaks a rule", () => {
    const all = [...sources, ...generated].flatMap((f) => findings(f.label, f.text));
    expect(all).toEqual([]);
  });

  it("F2 http: is only the SVG namespace, once in dom.ts and once in dom.js", () => {
    const where = (files: { label: string; text: string }[]) =>
      files.flatMap((f) =>
        f.text
          .split("http:")
          .slice(1)
          .map(() => f.label),
      );
    expect(where(sources)).toEqual(["client/dom.ts"]);
    expect(where(generated)).toEqual(['CLIENT_FILES["dom.js"]']);
    for (const f of [...sources, ...generated].filter((f) => /dom\.(ts|js)/.test(f.label)))
      expect(f.text.split("http://www.w3.org/2000/svg").length - 1).toBe(1);
  });
});
