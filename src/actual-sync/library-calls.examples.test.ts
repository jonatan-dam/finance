// T057 Library calls: the synthetic examples W1 to W14 (src/actual-sync/SPEC.md § Synthetic examples, Library
// calls examples; acceptance criterion B13), with a stand-in library in memory. Inputs, the calls to the library
// and the results are in fixtures/actual-sync/library-calls-examples.json.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answers,
  gives,
  libraryError,
  type LibraryMethod,
  opened,
  rejects,
  session,
} from "../../tests/helpers/library-calls.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { LibraryCalls } from "../../tests/helpers/library-types.js";

type Example = {
  readonly id: string;
  readonly title: string;
  readonly call: keyof LibraryCalls;
  readonly args: readonly unknown[];
  /** What methods of the library do instead of their normal work. */
  readonly library?: Readonly<
    Partial<Record<LibraryMethod, { readonly gives: unknown } | { readonly rejects: string }>>
  >;
  /** The replaced `fetch` has refused this before the call. */
  readonly refused?: "redirect" | "address";
  /** The calls to the library, each as its name and its arguments. */
  readonly calls: readonly (readonly [LibraryMethod, ...unknown[]])[];
  readonly result: unknown;
};

const FIXTURE = readJson("fixtures/actual-sync/library-calls-examples.json") as unknown as {
  readonly _synthetic: boolean;
  readonly examples: readonly Example[];
};

if (
  FIXTURE.examples.map(({ id }) => id).join() !== "W1,W2,W3,W4,W5,W6,W7,W8,W9,W10,W11,W12,W13,W14"
)
  throw new Error("the fixture must hold W1 to W14");

const answersOf = ({ library = {} }: Example): Answers =>
  Object.fromEntries(
    Object.entries(library).map(([method, does]) => [
      method,
      "gives" in does ? gives(does.gives) : rejects(libraryError(does.rejects)),
    ]),
  );

describe("B13 every Library calls example of the SPEC", () => {
  for (const x of FIXTURE.examples)
    it(`${x.id} ${x.title}`, async () => {
      const s = x.call === "open" ? session(answersOf(x)) : await opened(answersOf(x));
      if (x.refused) s.refuse(x.refused);
      const client = s.client as Record<string, (...args: readonly unknown[]) => Promise<unknown>>;
      expect(await client[x.call]?.(...x.args)).toStrictEqual(x.result);
      expect(s.calls.filter(([name]) => name !== "load")).toStrictEqual(x.calls);
    });
});
