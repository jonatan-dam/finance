// T182 ingest: the types of an answer that is not complete, and the comment on `FetchBatch.window`
// (src/ingest/SPEC.md § Incomplete answer; acceptance criteria PA1 and the last part of PA12). That index.ts exports
// no new name is checked by the lists in imported-day.test.ts (types) and dedup.boundaries.test.ts (functions).
// All data is synthetic.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { aggregatorRoute, ebPage, ITEMS, W } from "../../tests/helpers/import-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ACC } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import type { FetchBatch, MoneyResult } from "../core/index.js";
import type { BankRoute, ImportOutcome } from "./index.js";

describe("PA1 incomplete is an optional list of texts (checked by the type checker)", () => {
  it("in the result of BankRoute.parseTransactions", () => {
    expectTypeOf<ReturnType<BankRoute["parseTransactions"]>>().toEqualTypeOf<
      MoneyResult<
        {
          readonly batch: FetchBatch;
          readonly leftOut: number;
          readonly incomplete?: readonly string[];
        },
        string
      >
    >();
  });

  it("in the kind imported of ImportOutcome, and in no other kind", () => {
    expectTypeOf<ImportOutcome["transactions"]>().toEqualTypeOf<
      | { readonly kind: "none" }
      | {
          readonly kind: "imported";
          readonly inserted: number;
          readonly updated: number;
          readonly events: number;
          readonly leftOut: number;
          readonly incomplete?: readonly string[];
        }
      | { readonly kind: "failed"; readonly code: string }
    >();
  });
});

describe("PA1 the aggregator route never gives incomplete", () => {
  it("the keys are batch and leftOut, with items, without items and with one left out", () => {
    for (const { page, leftOut } of [
      { page: ebPage(ITEMS.coffee), leftOut: 0 },
      { page: ebPage(), leftOut: 0 },
      { page: ebPage(ITEMS.coffee, ITEMS.informational), leftOut: 1 },
    ]) {
      const raw = { window: W, pages: [page] };
      const parsed = aggregatorRoute().parseTransactions(ACC, raw, "raw:acc-001:1");
      if (!parsed.ok) return expect.fail(`expected ok, got ${parsed.error}`);
      expect(Object.keys(parsed.value).sort()).toEqual(["batch", "leftOut"]);
      expect(parsed.value.leftOut).toBe(leftOut);
    }
  });
});

describe("PA12 the comment on FetchBatch.window", () => {
  /** The words of the comment before `window` in the type `FetchBatch` of `source`; null when there is none. */
  function commentOnWindow(source: string): string | null {
    const file = ts.createSourceFile("source.ts", source, ts.ScriptTarget.Latest, true);
    for (const s of file.statements) {
      if (!ts.isTypeAliasDeclaration(s) || s.name.text !== "FetchBatch") continue;
      if (!ts.isTypeLiteralNode(s.type)) return null;
      const member = s.type.members.find((m) => m.name?.getText() === "window");
      if (member === undefined) return null;
      const ranges = ts.getLeadingCommentRanges(source, member.getFullStart()) ?? [];
      const text = ranges.map(({ pos, end }) => source.slice(pos, end)).join(" ");
      return text
        .replaceAll(/\/\*\*|\*\/|^\s*\*/gm, " ")
        .replaceAll(/\s+/g, " ")
        .trim();
    }
    return null;
  }

  it("in src/core/types.ts it has the words of src/core/SPEC.md, with the exception for an incomplete answer", () => {
    const spec = readFileSync(repoPath("src/core/SPEC.md"), "utf8");
    const block = [...spec.matchAll(/^```ts\n(.*?)^```/gms)]
      .map(([, code]) => code ?? "")
      .find((code) => code.includes("export type FetchBatch ="));
    const approved = commentOnWindow(block ?? "");
    expect(approved).toContain("says beside it that the answer is not complete");
    expect(commentOnWindow(readFileSync(repoPath("src/core/types.ts"), "utf8"))).toBe(approved);
  });
});
