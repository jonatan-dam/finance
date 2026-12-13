// T023 amendment, criterion A29 (SPEC.md § Acceptance criteria › T023 amendment; core criteria C3–C5):
// the shared output types exported from this module's index.ts are the core types, and no source file
// of this module declares a type named FetchedTransaction, FetchBatch, AccountBalance or IsoDate.
// The type-level part is checked by `pnpm typecheck` (tsconfig includes test files).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { moduleSources, stripComments } from "../../../tests/helpers/boundaries.js";
import type { AccountBalance, FetchBatch, FetchedTransaction } from "./index.js";
import type {
  AccountBalance as CoreAccountBalance,
  FetchBatch as CoreFetchBatch,
  FetchedTransaction as CoreFetchedTransaction,
} from "../../core/index.js";

/** True only when A and B are identical types (keys, `readonly`, optionality and member types). */
/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters -- the identity-check idiom needs T */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/* eslint-enable @typescript-eslint/no-unnecessary-type-parameters */

const NAMES = ["FetchedTransaction", "FetchBatch", "AccountBalance", "IsoDate"] as const;

describe("A29: the shared output types are core's, and this module declares none of them", () => {
  it("FetchedTransaction, FetchBatch and AccountBalance from index.ts equal the core types (checked by tsc)", () => {
    const fetched: Equal<FetchedTransaction, CoreFetchedTransaction> = true;
    const fetchBatch: Equal<FetchBatch, CoreFetchBatch> = true;
    const accountBalance: Equal<AccountBalance, CoreAccountBalance> = true;
    expect([fetched, fetchBatch, accountBalance]).toEqual([true, true, true]);
  });

  it.each(NAMES)("no non-test source file of this module declares a type named %s", (name) => {
    const decl = new RegExp(`\\b(?:type\\s+${name}\\s*(?:<[^=]*>)?\\s*=|interface\\s+${name}\\b)`);
    const declaring = moduleSources("adapters/enable-banking")
      .filter(({ text }) => decl.test(stripComments(text)))
      .map(({ file }) => file);
    expect(declaring).toEqual([]);
  });
});
