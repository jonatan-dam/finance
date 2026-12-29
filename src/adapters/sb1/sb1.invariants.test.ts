// T135 SB1 adapter: the invariants on what the code may hold (SPEC.md § Invariants): no rate, limit or tax
// literal, no bank name, no bank-specific branch, and nothing about BankID credentials. Checked over the
// module's source files, tests and comments excluded, and by behaviour where that is possible.
import { readdirSync } from "node:fs";
import * as fc from "fast-check";
import ts from "typescript";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { moduleSources } from "../../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson, repoPath } from "../../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { CALLS, harness, SETUP } from "../../../tests/helpers/sb1.js";

/** Every syntax node of the module's source files, with its file and line. Comments are not nodes. */
const nodes = moduleSources("adapters/sb1").flatMap(({ file, text }) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: { node: ts.Node; at: string }[] = [];
  const visit = (node: ts.Node): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    found.push({ node, at: `${file}:${String(line)}` });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
});

/** The texts in the code: strings, the fixed parts of templates, and regular expressions. */
const texts = nodes.flatMap(({ node, at }) =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddle(node) ||
  ts.isTemplateTail(node) ||
  ts.isRegularExpressionLiteral(node)
    ? [{ text: node.text, at }]
    : [],
);

const NUMBER = /^-?\d+(\.\d+)?$/;

/** The numbers in data/: every fact with a numeric unit, and every value of a tax year. */
function numbersInData(): number[] {
  const { facts } = readJson("data/facts.json") as unknown as {
    facts: { unit: string; value: string }[];
  };
  const values: unknown[] = facts
    .filter(({ unit }) => !["text", "account_number", "date"].includes(unit))
    .map(({ value }) => value);
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if ("value" in node && "unit" in node) values.push(node.value);
    Object.values(node).forEach(walk);
  };
  for (const name of readdirSync(repoPath("data/tax")))
    if (name.endsWith(".json")) walk(readJson(`data/tax/${name}`));
  return values.flatMap((v) => (NUMBER.test(String(v)) ? [Number(v)] : []));
}

/** The number of a fact of this route, by its id. */
function lifetime(id: string): number {
  const { facts } = readJson("data/facts.json") as unknown as {
    facts: { id: string; value: string }[];
  };
  const value = facts.find((f) => f.id === `sb1.personal_client.${id}`)?.value ?? "";
  if (!NUMBER.test(value)) throw new Error(`the fact ${id} is not a number`);
  return Number(value);
}

/** Numbers that are no rate, limit or tax value, whatever data/ holds: counts, units and what the SPEC names. */
const TECHNICAL = new Set([
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 100], // counts, positions and the first digit of a status
  ...[24, 60, 1000, 3600, 60_000, 86_400, 3_600_000, 86_400_000], // units of time
  ...[200, 299, 300, 399, 400, 429, 499, 500, 599, 600], // statuses, § Errors and retries
  ...[1024, 8192, 16_777_216], // lengths, § Login and tokens and § HTTP client
]);

/** The 10 in `parseInt(text, 10)`. The lifetime of an access token has the same value in data/. */
const isRadix = (node: ts.Node): boolean =>
  ts.isCallExpression(node.parent) &&
  node.parent.arguments[1] === node &&
  /(^|\.)parseInt$/.test(node.parent.expression.getText());

describe("invariant: no rate, limit or tax literal in code", () => {
  it("no number in the code, also as a text, is a value from data/ or a lifetime of a token", () => {
    const access = lifetime("access_token_lifetime"); // minutes
    const refresh = lifetime("refresh_token_lifetime"); // days
    const fromData = new Set(
      [
        ...numbersInData(),
        ...[access, access * 60, access * 60_000],
        ...[refresh, refresh * 86_400, refresh * 86_400_000],
      ].filter((n) => !TECHNICAL.has(n)),
    );
    expect(fromData).toContain(refresh);

    const literals = nodes.flatMap(({ node, at }) =>
      (ts.isNumericLiteral(node) && !isRadix(node)) ||
      (ts.isStringLiteralLike(node) && NUMBER.test(node.text))
        ? [{ value: Math.abs(Number(node.text)), at }]
        : [],
    );
    expect(literals.length).toBeGreaterThan(0);
    expect(literals.filter(({ value }) => fromData.has(value))).toEqual([]);
  });
});

describe("invariant: no bank name and no bank-specific branch in code (ADR 0003)", () => {
  it("no text in the code holds a name with 'bank' in it, such as 'examplebank' or 'bank 1'", () => {
    // The word alone is allowed ("the bank"), and so is the option `bankParameter`.
    const name = /[\p{L}\p{N}]-?bank|bank[\s_-]*\p{N}/iu;
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter(({ text }) => name.test(text))).toEqual([]);
  });

  it("the code compares the bank parameter with nothing but null or undefined", () => {
    const comparisons = nodes.flatMap(({ node, at }) => {
      if (ts.isSwitchStatement(node)) return [{ sides: [node.expression.getText(), "case"], at }];
      if (!ts.isBinaryExpression(node)) return [];
      return /^[!=]==?$/.test(node.operatorToken.getText())
        ? [{ sides: [node.left.getText(), node.right.getText()], at }]
        : [];
    });
    const ofBank = comparisons.filter(({ sides }) => sides.some((s) => /bankParameter/.test(s)));
    const others = ofBank.filter(({ sides }) => !sides.some((s) => /^(null|undefined)$/.test(s)));
    expect(others).toEqual([]);
  });

  it("property: any bank parameter only adds itself to the address", () => {
    const address = (options: Parameters<typeof harness>[0]) =>
      harness(options).login.loginUrl({ redirectUrl: SETUP.redirectUrl, state: "s-1" });
    const without = address({});
    fc.assert(
      fc.property(fc.string(), fc.string(), (name, value) => {
        const added = new URLSearchParams([[name, value]]).toString();
        expect(address({ options: { bankParameter: { name, value } } })).toBe(
          `${without}&${added}`,
        );
      }),
    );
  });

  it.each(CALLS)(
    "property: $name sends the same request and gives the same result for any bank parameter",
    async ({ at, call }) => {
      const plain = harness({ at });
      const result = await call(plain);
      expect(result.ok).toBe(true);
      await fc.assert(
        fc.asyncProperty(fc.string(), fc.string(), async (name, value) => {
          const h = harness({ at, options: { bankParameter: { name, value } } });
          expect(await call(h)).toStrictEqual(result);
          expect(h.requests).toStrictEqual(plain.requests);
        }),
      );
    },
  );
});

describe("invariant: never sees BankID credentials", () => {
  it("no name and no text in the code is about BankID", () => {
    const names = nodes.flatMap(({ node, at }) =>
      ts.isIdentifier(node) ? [{ text: node.text, at }] : [],
    );
    expect(names.length).toBeGreaterThan(0);
    // "bankIdentifier" is another word.
    const bankId = /bank[\s_-]?id(?!entif)/i;
    expect([...names, ...texts].filter(({ text }) => bankId.test(text))).toEqual([]);
  });

  it("the address asks the user for nothing: it holds only the parameters of § Login and tokens", () => {
    const h = harness({
      options: { scope: "syn.read", bankParameter: { name: "syn_bank", value: "bank-x" } },
    });
    const url = new URL(h.login.loginUrl({ redirectUrl: SETUP.redirectUrl, state: "s-1" }));
    expect([...url.searchParams.keys()]).toEqual([
      ...["response_type", "client_id", "redirect_uri", "state", "scope", "syn_bank"],
    ]);
  });

  it.each([
    { ...CALLS[0], fields: ["grant_type", "code", "redirect_uri"] },
    { ...CALLS[1], fields: ["grant_type", "refresh_token"] },
  ])(
    "$name sends only the fields of § Login and tokens, and never to the address of the login",
    async ({ at, call, fields }) => {
      const client = { body: ["client_id", "client_secret"], basic: [] };
      for (const clientAuthentication of ["body", "basic"] as const) {
        const h = harness({ at, options: { clientAuthentication } });
        await call(h);
        expect(h.requests.map(({ url }) => url)).toEqual([SETUP.options.tokenUrl]);
        const sent = new URLSearchParams(h.requests[0]?.body ?? "");
        expect([...sent.keys()]).toEqual([...fields, ...client[clientAuthentication]]);
      }
    },
  );
});
