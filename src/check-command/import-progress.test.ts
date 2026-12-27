// T107 check command: checkImport (src/check-command/SPEC.md § Check command, "Internal"; § Failures; criterion CP7). A real
// store, or a repository of which only `state` can be called where a failure or the calls matter. The errors in a whole
// command are in run.imports.test.ts. All values are synthetic.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type AccountImportCheck, machine } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importedUpTo, NOT_VALID, U, withState } from "../../tests/helpers/check-imports.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withStore } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
import type { ImportRepository } from "../store/index.js";

afterEach(removeTempDirs);

/** The internal function, with the signature of the SPEC (§ Check command, "Internal"). */
type Module = {
  readonly checkImport: (
    imports: ImportRepository,
    accountId: string,
  ) => Promise<AccountImportCheck>;
};
let checkImport: Module["checkImport"];
beforeAll(async () => {
  // Not part of the public API, so there is no stub of it: the file is found when the tests run.
  const file = new URL("./import-progress.ts", import.meta.url).href;
  ({ checkImport } = (await import(/* @vite-ignore */ file)) as Module);
});

type State = ReturnType<ImportRepository["state"]>;
/** A repository whose `state` runs `answer`. Every call is noted, and any other method rejects. */
function onlyState(answer: () => State) {
  const calls: string[] = [];
  const refuse = (name: string) => (): Promise<never> => {
    calls.push(name);
    return Promise.reject(new Error(`unexpected call of ${name}`));
  };
  const imports: ImportRepository = {
    records: refuse("records"),
    raw: refuse("raw"),
    events: refuse("events"),
    balances: refuse("balances"),
    commit: refuse("commit"),
    state: (accountId) => {
      calls.push(`state ${accountId}`);
      return answer();
    },
  };
  return { imports, calls };
}

describe("CP7 checkImport", () => {
  it("gives the progress of the account asked for, and stored-invalid for a state that is not valid", async () => {
    let data = withState({}, "acc-001", U);
    data = withState(data, "acc-002", importedUpTo("2026-02-27"));
    data = withState(data, "acc-003", NOT_VALID);
    data = withState(data, "acc-004", null);
    const setup = await machine({ data });
    await withStore(setup, async ({ imports }) => {
      for (const [accountId, result] of [
        ["acc-001", { kind: "never-imported", lastTried: "2026-03-10", triedOnOtherDay: true }],
        ["acc-002", { kind: "imported", to: "2026-02-27" }],
        ["acc-003", { kind: "error", code: "stored-invalid" }],
        ["acc-004", { kind: "error", code: "stored-invalid" }],
        ["acc-005", { kind: "never-tried" }],
      ] as const)
        expect(await checkImport(imports, accountId)).toStrictEqual({ accountId, result });
    });
  });

  it("reads the state of that account once, and calls nothing else of the store", async () => {
    const { imports, calls } = onlyState(() =>
      Promise.resolve({ ok: true, value: { revision: 3, state: U } }),
    );
    expect((await checkImport(imports, "acc-002")).result.kind).toBe("never-imported");
    expect(calls).toEqual(["state acc-002"]);
  });

  const MARKER = "THROWMARK";
  const FAILURES: readonly { readonly name: string; readonly answer: () => State }[] = [
    {
      name: "gives storage",
      answer: () => Promise.resolve({ ok: false, error: { kind: "storage" } }),
    },
    {
      name: "gives not-found",
      answer: () => Promise.resolve({ ok: false, error: { kind: "not-found" } }),
    },
    {
      name: "throws",
      answer: () => {
        throw new Error(`synthetic failure ${MARKER}`);
      },
    },
    {
      name: "rejects",
      answer: () => Promise.reject(new RangeError(`synthetic failure ${MARKER}`)),
    },
  ];
  it.each(FAILURES)(
    "state $name: error, storage, without a rejection or the text of the exception",
    async ({ answer }) => {
      const check = await checkImport(onlyState(answer).imports, "acc-002");
      expect(check).toStrictEqual({
        accountId: "acc-002",
        result: { kind: "error", code: "storage" },
      });
      expect(JSON.stringify(check)).not.toContain(MARKER);
    },
  );
});
