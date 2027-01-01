// T201 SB1 adapter, cut lists: the types of SPEC.md § Types of cut lists (acceptance criteria CL1 and CL9).
// The first test is decided by the type checker (pnpm typecheck). The others read the text of types.ts, because the
// stubs of the tests phase are wider than the SPEC: the code before T201 has to compile with them.
import { readFileSync } from "node:fs";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { Sb1ReadError, Sb1RequestCount } from "./index.js";

const TYPES = readFileSync(new URL("./types.ts", import.meta.url), "utf8");

/** The text of an exported type up to the `;` that ends it, without comments. */
function declaration(name: string): string {
  const code = TYPES.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const found = new RegExp(`^export type ${name} =([\\s\\S]*?);$(?!\\n {2})`, "m").exec(code);
  if (found?.[1] === undefined) throw new Error(`types.ts has no type ${name}`);
  return found[1];
}

/** The names of the members of an object type, with a `?` for an optional one. */
const members = (name: string): string[] =>
  [...declaration(name).matchAll(/^ {2}readonly (\w+\??):/gm)].map((match) => match[1] ?? "");

describe("CL9 the types of cut lists", () => {
  it("Sb1RequestCount holds numbers and an error only", () => {
    expectTypeOf<Sb1RequestCount>().toEqualTypeOf<{
      readonly sent: number;
      readonly most: number | null;
      readonly stoppedBy: Sb1ReadError | null;
    }>();
  });

  it("AccountFetch always has the member requests", () => {
    expect(members("AccountFetch")).toEqual(["transactions", "balance", "requests"]);
  });

  it("Sb1Incomplete has not-shown in place of row-limit", () => {
    const names = [...declaration("Sb1Incomplete").matchAll(/"([^"]*)"/g)].map((match) => match[1]);
    expect(names).toEqual(["errors", "not-shown", "skipped"]);
  });
});

describe("CL1 the options", () => {
  it("Sb1ReaderOptions has no rowLimit", () => {
    expect(members("Sb1ReaderOptions")).toEqual([
      "baseUrl",
      "accept",
      "accountsRequest",
      "transactionsRequest",
      "accountKeyStable",
      "maxRetries",
      "retryBackoffMs",
      "requestTimeoutMs",
    ]);
  });
});
