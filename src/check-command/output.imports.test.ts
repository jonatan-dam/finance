// T107 check command: importLine (src/check-command/SPEC.md § Output, Imports; criterion CP5). Every kind of result has its
// expected text here. All values are synthetic.
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { AccountImportCheck } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";

/** The internal function, with the signature of the SPEC (§ Check command, "Internal"). */
type Output = { readonly importLine: (check: AccountImportCheck) => string };
let output: Output;
beforeAll(async () => {
  // output.ts is not part of the public API, so there is no stub of it: it is found when the tests run.
  const file = new URL("./output.ts", import.meta.url).href;
  output = (await import(/* @vite-ignore */ file)) as Output;
});

/** The line of a result; frozen, because the function is pure. */
const line = (result: AccountImportCheck["result"], accountId = "acc-007"): string =>
  output.importLine(deepFreeze({ accountId, result }));

const DAYS = ["0000-01-01", "2026-03-10", "9999-12-31"];

describe("CP5 importLine", () => {
  it.each(DAYS)("imported up to %s: the day as it is", (to) => {
    expect(line({ kind: "imported", to })).toBe(`import of acc-007: transactions up to ${to}`);
  });

  it.each(DAYS)(
    "never imported, last tried on %s: the day as it is, the same line whether tried on another day or not",
    (lastTried) => {
      for (const triedOnOtherDay of [true, false])
        expect(line({ kind: "never-imported", lastTried, triedOnOtherDay })).toBe(
          `import of acc-007: never imported, last tried on ${lastTried}`,
        );
    },
  );

  it("never tried", () => {
    expect(line({ kind: "never-tried" })).toBe("import of acc-007: never tried");
  });

  it.each(["storage", "stored-invalid"] as const)("error, %s", (code) => {
    expect(line({ kind: "error", code })).toBe(`import of acc-007: error, ${code}`);
  });

  it("the line names the account of the result", () => {
    expect(line({ kind: "never-tried" }, "acc-002")).toBe("import of acc-002: never tried");
  });
});
