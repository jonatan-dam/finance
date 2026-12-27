// T093 check command: the examples K1 to K12 (src/check-command/SPEC.md § Synthetic examples; criterion CK12), and T095:
// K18 to K25, with the transfers (CT11), T102: K26 to K35, with the tax card (CG12), and T107: K36 to K45, with the
// imports (CP12). A real store in a temporary directory, filled with the data of examples B1 to B12 of src/reconcile/SPEC.md and with the records of the example.
// `command` also checks after every run what holds for all of them (tests/helpers/check-command.ts).
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccountPlan,
  command,
  type Data,
  DEFAULT_ACCOUNTS,
  type Edit,
  machine,
  storedFor,
} from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type ImportSetup, withStates } from "../../tests/helpers/check-imports.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  exampleDataDir,
  type TaxCardSetup,
  taxEditsOf,
} from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { machineOf, type TransferSetup } from "../../tests/helpers/check-transfers.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { profileIn, putSecret, withStore } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { StoredAccount } from "../../tests/helpers/reconcile.js";

afterEach(removeTempDirs);

type RawExample = {
  readonly name: string;
  readonly stored?: Readonly<Record<string, string>>;
  readonly args?: readonly string[];
  readonly terminal?: boolean;
  readonly accounts?: readonly AccountPlan[];
  readonly includes_pending?: boolean;
  readonly wrong_key?: boolean;
  readonly raw_ref?: {
    readonly account: string;
    readonly booking_date: string;
    readonly raw_ref: string;
  };
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly exit: 0 | 1 | 2;
} & TransferSetup &
  TaxCardSetup &
  ImportSetup;
const { examples } = readJson("fixtures/check-command/examples.json") as unknown as {
  readonly examples: readonly RawExample[];
};

if (
  examples.map(({ name }) => name.split(" ")[0]).join() !==
  "K1,K2,K3,K4,K5,K6,K7,K8,K9,K10,K11,K12,K18,K19,K20,K21,K22,K23,K24,K25,K26,K27,K28,K29,K30,K31,K32,K33,K34,K35,K36,K37,K38,K39,K40,K41,K42,K43,K44,K45"
)
  throw new Error("the fixture must hold K1 to K12 and K18 to K45, each once");

const pendingIncluded: Edit = (doc) => {
  (profileIn(doc).balance_check as JsonObject).includes_pending = true;
};

/** `stored` with another rawRef in its only record of this booking date. */
function withRawRef(
  stored: StoredAccount,
  { booking_date, raw_ref }: NonNullable<RawExample["raw_ref"]>,
): StoredAccount {
  let changed = 0;
  const records = stored.records.map(({ id, document }) => {
    const record = document as { readonly bookingDate: string };
    if (record.bookingDate !== booking_date) return { id, document };
    changed += 1;
    return { id, document: { ...record, rawRef: raw_ref } };
  });
  if (changed !== 1) throw new Error("the example must change exactly one record");
  return { ...stored, records };
}

/** What `stored` and `raw_ref` of an example say of the stored data; undefined without `stored`. */
function dataOf({ stored, raw_ref }: RawExample): Data | undefined {
  if (stored === undefined || raw_ref === undefined) return stored;
  const { account } = raw_ref;
  const usual = storedFor(account, stored[account] ?? "");
  return { ...stored, [account]: withRawRef(usual, raw_ref) };
}

describe("CK12 the examples of the SPEC", () => {
  it.each(examples.map((e) => [e.name, e] as const))("%s", async (_name, e) => {
    const { edits = [], ...data } = machineOf(e, withStates(e, dataOf(e)));
    const setup = await machine({
      accounts: e.accounts ?? DEFAULT_ACCOUNTS,
      edits: [
        ...edits,
        ...(e.includes_pending === true ? [pendingIncluded] : []),
        ...taxEditsOf(e),
      ],
      ...data,
    });
    if (e.wrong_key === true) putSecret(setup, "store-key", `${"8".repeat(64)}\n`);
    const ran = await command(setup, {
      args: e.args ?? [],
      dataDir: exampleDataDir(setup, e),
      stdoutIsTerminal: e.terminal ?? true,
    });
    expect(ran).toEqual({ code: e.exit, out: e.out, err: e.err });
  });

  it("K11: the empty store that was made opens with the key, and holds nothing", async () => {
    const setup = await machine();
    expect(existsSync(setup.storePath)).toBe(false);
    expect((await command(setup)).code).toBe(0);
    expect(existsSync(setup.storePath)).toBe(true);
    await withStore(setup, async ({ imports, consents, scenarios }) => {
      expect(await imports.balances("acc-003")).toEqual({ ok: true, value: [] });
      expect(await consents.bankIds()).toEqual({ ok: true, value: [] });
      expect(await scenarios.list()).toEqual({ ok: true, value: [] });
    });
  });
});
