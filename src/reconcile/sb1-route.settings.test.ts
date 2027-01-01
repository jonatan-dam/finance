// T189 reconcile, SB1 route: the first five rows of src/reconcile/SPEC.md § Settings (criterion BV4). Both accounts of
// the config are at bank-a, whose adapter is `sb1`. The config always has a complete profile `profile-other` that no bank
// names, so a guess from another profile would show. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Json, JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountOf,
  bal,
  fakeImports,
  inputOf,
  loaded,
  readsOf,
  rec,
  storedOf,
} from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AVAILABLE,
  BALANCE,
  BALANCE_NAMES,
  ownProfile,
} from "../../tests/helpers/reconcile-sb1.js";
import type { InstanceConfig } from "../config/index.js";
import { balanceCheckRules, checkBalances } from "./index.js";

const IDS = ["acc-001", "acc-002"] as const;

/** Both accounts at the SB1 bank with this profile; null for `profile: null`. */
function sb1Config(profile: JsonObject | null): InstanceConfig {
  const named: readonly (readonly [string, Json])[] =
    profile === null
      ? []
      : [
          ["profiles.profile-own", profile],
          ["banks[0].profile", "profile-own"],
        ];
  const config = loaded(["accounts[1].bank", "bank-a"], ...named, [
    "profiles.profile-other",
    ownProfile(),
  ]);
  for (const id of IDS) {
    const bank = config.banks.find((b) => b.id === accountOf(config, id).bank);
    expect(bank).toMatchObject({
      adapter: "sb1",
      profile: profile === null ? null : "profile-own",
    });
  }
  return config;
}

/** Two days that would be equal for either name of the balance, and for both accounts. */
const storedFor = (name: string) =>
  Object.fromEntries(
    IDS.map((id) => [
      id,
      storedOf(
        id,
        inputOf(
          [bal(1, 100_000, { balanceType: name }), bal(2, 88_000, { balanceType: name })],
          [rec(1, "2026-02-20", -5_000), rec(2, "2026-03-02", -12_000)],
        ),
      ),
    ]),
  );

const PENDING_CHECK = { includes_pending: true, sign: "owed_negative" };
type UnknownRow = {
  readonly row: string;
  readonly profile: JsonObject | null;
  readonly reason: "not-configured" | "balance-includes-pending";
};
const UNKNOWN_ROWS: readonly UnknownRow[] = [
  { row: "row 1, profile: null", profile: null, reason: "not-configured" },
  ...BALANCE_NAMES.map((name) => ({
    row: `row 2, a profile with balance_type ${name} and without balance_check`,
    profile: ownProfile({ balance_type: name, balance_check: undefined }),
    reason: "not-configured" as const,
  })),
  {
    row: "row 3, a profile with balance_check and without balance_type",
    profile: ownProfile({ balance_type: undefined }),
    reason: "not-configured",
  },
  ...BALANCE_NAMES.map((name) => ({
    row: `row 4, both, with balance_type ${name} and includes_pending true`,
    profile: ownProfile({ balance_type: name, balance_check: PENDING_CHECK }),
    reason: "balance-includes-pending" as const,
  })),
];

describe("BV4 the rows of § Settings that give unknown", () => {
  // Not it.each: that cuts a long name off.
  for (const { row, profile, reason } of UNKNOWN_ROWS)
    it(`${row}: balanceCheckRules gives ${reason}, and checkBalances makes no store call`, async () => {
      const config = sb1Config(profile);
      for (const id of IDS)
        expect(balanceCheckRules(accountOf(config, id), config), id).toStrictEqual({
          ok: false,
          error: reason,
        });
      const { imports, calls } = fakeImports(storedFor(BALANCE));
      expect(await checkBalances(imports, config)).toStrictEqual(
        IDS.map((accountId) => ({ accountId, result: { kind: "unknown", reason } })),
      );
      expect(calls).toEqual([]);
    });
});

describe("BV4 row 5 of § Settings, both with includes_pending false", () => {
  it.each(BALANCE_NAMES)("with balance_type %s: the rules have exactly that name", (name) => {
    const config = sb1Config(ownProfile({ balance_type: name }));
    for (const id of IDS)
      expect(balanceCheckRules(accountOf(config, id), config), id).toStrictEqual({
        ok: true,
        value: { balanceType: name, sign: "owed_negative", from: null, toleranceOre: m(0) },
      });
  });

  it.each([
    { name: BALANCE, other: AVAILABLE },
    { name: AVAILABLE, other: BALANCE },
  ])(
    "with balance_type $name: stored balances of that name are compared, and those of $other are not",
    async ({ name, other }) => {
      const config = sb1Config(ownProfile({ balance_type: name }));
      const { imports, calls } = fakeImports(storedFor(name));
      const checks = await checkBalances(imports, config);
      expect(checks).toMatchObject(
        IDS.map((accountId) => ({ accountId, result: { kind: "equal", compared: 2 } })),
      );
      expect(calls).toEqual(readsOf(...IDS));

      expect(await checkBalances(fakeImports(storedFor(other)).imports, config)).toStrictEqual(
        IDS.map((accountId) => ({
          accountId,
          result: { kind: "unknown", reason: "too-few-balances" },
        })),
      );
    },
  );
});
