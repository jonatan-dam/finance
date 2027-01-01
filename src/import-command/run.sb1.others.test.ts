// T204 import command, SB1 route: the numbers of other accounts with the real reader and the fake bank (criterion OM9 and
// the examples OX7 and OX8 of src/ingest/SPEC.md § Numbers of other accounts). The whole of stdout and stderr is
// compared. `command` checks the general rules after each run. All data is synthetic.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withoutBankB, withStore } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, done, type Edit, type Ran } from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  dateText,
  importedOf,
  isLonger,
  itemsText,
  LONGER_CALL,
  opOf,
  REFRESH_CALL,
  run,
  SB1_CALLS,
  SB1_PAIR,
  sb1World,
  type Sb1World,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { numbersOf } from "../../tests/helpers/sb1-cut-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { okOf } from "../../tests/helpers/scenarios.js";

afterEach(removeTempDirs);

/** The only item of `acc-002`: −20.00 on 2026-03-08. */
const QUIET = itemsText([
  {
    id: '"SYN-QUIET"',
    date: dateText("2026-03-08"),
    interestDate: dateText("2026-03-08"),
    amount: "-20.00",
    description: '"QUIET 1"',
  },
]);

/** The setup of IX1 without `bank-b`; `acc-002` has one item, and no older one. */
async function quietWorld(...edits: readonly Edit[]): Promise<Sb1World> {
  const w = await sb1World({ config: [withoutBankB, ...edits], consents: [] });
  w.bank.answers["K-2"] = QUIET;
  w.bank.longer["K-2"] = QUIET;
  return w;
}
/** `acc-002` before `acc-001` in the config. */
const quietFirst: Edit = (doc) => {
  (doc.accounts as JsonObject[]).reverse();
  expect((doc.accounts as JsonObject[]).map(({ id }) => id)).toEqual(["acc-002", "acc-001"]);
};

/** Each request of a run: what it is for, and for transactions the account key and whether it is the longer period. */
const askedFor = ({ requests }: Ran): string[] =>
  requests.map((req) => {
    const op = opOf(req);
    if (op !== "transactions") return op;
    const key = new URL(req.url).searchParams.get("account") ?? "";
    return `${key} ${isLonger(req) ? "longer period" : "window"}`;
  });

/** `longer` and `others` of the only stored text of an account. */
const storedNumbers = (w: Sb1World, accountId: string) =>
  withStore(w.setup, async ({ imports }) => {
    const { pages } = (
      okOf(await imports.raw(accountId, 1)) as {
        readonly transactions: { readonly pages: readonly string[] };
      }
    ).transactions;
    expect(pages).toHaveLength(1);
    return numbersOf(pages[0] ?? "");
  });
const amountsOf = async (w: Sb1World, accountId: string) =>
  (await importedOf(w, accountId)).records.map(({ amount }) => amount);

describe("OM9 the numbers of other accounts in the import command", () => {
  it("OX7 quiet account second: both lines are complete, no longer period for acc-002, others 100 in its stored text, exit code 0", async () => {
    const w = await quietWorld();
    const ran = await run(w, at("06:05"));
    expect(ran).toMatchObject({
      code: 0,
      out: [done("acc-001", 1), done("acc-002", 1)],
      err: SB1_CALLS,
    });
    expect(askedFor(ran)).toEqual([
      "refresh-tokens",
      "K-1 window",
      "balance",
      "K-1 longer period",
      "K-2 window",
      "balance",
    ]);
    expect(await storedNumbers(w, "acc-001")).toEqual({ longer: 100, others: null });
    expect(await storedNumbers(w, "acc-002")).toEqual({ longer: null, others: 100 });
    expect(await amountsOf(w, "acc-001")).toEqual([-4500]);
    expect(await amountsOf(w, "acc-002")).toEqual([-2000]);
  });

  it("OX8 quiet account first: its line comes first with incomplete not-shown, a longer period for both, others 1 for acc-001, exit code 2", async () => {
    const w = await quietWorld(quietFirst);
    const ran = await run(w, at("06:05"));
    expect(ran).toMatchObject({
      code: 2,
      out: [
        "acc-002: fetched, transactions ok, balance ok; import: transactions inserted 1 updated 0 events 0 left out 0 incomplete not-shown, balance saved",
        done("acc-001", 1),
      ],
      err: [REFRESH_CALL, ...SB1_PAIR, LONGER_CALL, ...SB1_PAIR, LONGER_CALL],
    });
    expect(askedFor(ran)).toEqual([
      "refresh-tokens",
      "K-2 window",
      "balance",
      "K-2 longer period",
      "K-1 window",
      "balance",
      "K-1 longer period",
    ]);
    expect(await storedNumbers(w, "acc-002")).toEqual({ longer: 1, others: null });
    expect(await storedNumbers(w, "acc-001")).toEqual({ longer: 100, others: 1 });
    expect(await amountsOf(w, "acc-002")).toEqual([-2000]);
    expect(await amountsOf(w, "acc-001")).toEqual([-4500]);
  });
});
