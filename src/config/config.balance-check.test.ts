// T087 config: the balance check options (src/config/SPEC.md § Acceptance criteria › Balance check options,
// BS2–BS8; BS1 is about the approved tests, which stay as they are, BS9 is in
// config.balance-check-types.test.ts and BS10 in config.balance-check.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json: `profile-b` has a balance_type and is named by the
// enable-banking bank, `profile-c` has no balance_type and no bank names it, `accounts[0]` is at the sb1
// bank with `profile: null` and `accounts[1]` is at the bank with `profile-b`. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  getAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { BalanceCheckConfig, ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

/** `B` of the criteria. */
const B = { includes_pending: false, sign: "owed_negative" } as const satisfies BalanceCheckConfig;

const CHECK_B = "profiles.profile-b.balance_check";
const CHECK_C = "profiles.profile-c.balance_check";
const PENDING = `${CHECK_B}.includes_pending`;
const SIGN = `${CHECK_B}.sign`;
const FROM_0 = "accounts[0].balance_check_from";
const FROM_1 = "accounts[1].balance_check_from";

type Edit = readonly [path: string, value: Json];

/** Parses the fixture with each [path, value] set in order. */
function parseWith(...edits: Edit[]): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of edits) setAt(c, path, value);
  return parseConfig(c, FILE);
}

/** `B` without one field. */
const checkWithout = (field: keyof BalanceCheckConfig): JsonObject =>
  Object.fromEntries(Object.entries<Json>(B).filter(([key]) => key !== field));

/** Kind and path of every issue, sorted by path. */
const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result)
    .map(({ kind, path }) => ({ kind, path }))
    .sort((a, b) => a.path.localeCompare(b.path));

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
function expectRejectedAt(result: ConfigResult<InstanceConfig>, path: string): void {
  expect(kindsAndPaths(result)).toEqual([{ kind: "invalid-schema", path }]);
}

/** Keys of the profiles that have a `balance_check` key. */
const profilesWithCheck = (config: InstanceConfig) =>
  Object.entries(config.profiles)
    .filter(([, profile]) => "balance_check" in profile)
    .map(([key]) => key);

/** Ids of the accounts that have a `balance_check_from` key. */
const accountsWithFrom = (config: InstanceConfig) =>
  config.accounts.filter((account) => "balance_check_from" in account).map(({ id }) => id);

const label = (value: Json) => JSON.stringify(value);

describe("BS2: config/example.json carries the new fields and loads with them", () => {
  it("only example-card-profile has a balance_check, equal to B; only acc-003 has a balance_check_from", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(getAt(raw, "profiles.example-card-profile.balance_check")).toEqual(B);
    expect("balance_check" in (getAt(raw, "profiles.example-stable-id-profile") as object)).toBe(
      false,
    );
    const from = (raw.accounts as JsonObject[])
      .filter((account) => "balance_check_from" in account)
      .map((account) => [account.id, account.balance_check_from]);
    expect(from).toEqual([["acc-003", "2026-03-01"]]);
  });

  it("loads with ok: true, and the returned config holds these values unchanged", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(profilesWithCheck(config)).toEqual(["example-card-profile"]);
    expect(config.profiles["example-card-profile"]?.balance_check).toEqual(B);
    expect(accountsWithFrom(config)).toEqual(["acc-003"]);
    expect(config.accounts.find(({ id }) => id === "acc-003")?.balance_check_from).toBe(
      "2026-03-01",
    );
  });
});

describe("BS3: each new field is optional, and an absent field stays absent", () => {
  it("without the new fields the fixture loads, and no returned profile has a balance_check key", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    expect(Object.keys(config.profiles).sort()).toEqual(["profile-b", "profile-c"]);
    expect(profilesWithCheck(config)).toEqual([]);
  });

  it("without the new fields the fixture loads, and no returned account has a balance_check_from key", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    expect(config.accounts).toHaveLength(2);
    expect(accountsWithFrom(config)).toEqual([]);
  });

  it("B on profile-b alone loads; no other profile gets one and no account has a balance_check_from key", () => {
    const config = valueOf(parseWith([CHECK_B, { ...B }]));
    expect(config.profiles["profile-b"]?.balance_check).toEqual(B);
    expect(profilesWithCheck(config)).toEqual(["profile-b"]);
    expect(accountsWithFrom(config)).toEqual([]);
  });

  it("balance_check_from on accounts[1] alone loads; the other account and the profiles get no new key", () => {
    const config = valueOf(parseWith([FROM_1, "2026-03-01"]));
    expect(config.accounts[1]?.balance_check_from).toBe("2026-03-01");
    expect(accountsWithFrom(config)).toEqual(["acc-002"]);
    expect(profilesWithCheck(config)).toEqual([]);
  });

  it("both together load, and both are returned", () => {
    const config = valueOf(parseWith([CHECK_B, { ...B }], [FROM_1, "2026-03-01"]));
    expect(config.profiles["profile-b"]?.balance_check).toEqual(B);
    expect(config.accounts[1]?.balance_check_from).toBe("2026-03-01");
    expect(profilesWithCheck(config)).toEqual(["profile-b"]);
    expect(accountsWithFrom(config)).toEqual(["acc-002"]);
  });
});

describe("BS4: balance_check accepts every combination of its two fields", () => {
  for (const includes_pending of [true, false]) {
    for (const sign of ["owed_negative", "owed_positive"] as const) {
      const check = { includes_pending, sign };
      it(`accepts ${label(check)} and returns it unchanged`, () => {
        const config = valueOf(parseWith([CHECK_B, check]));
        expect(config.profiles["profile-b"]?.balance_check).toStrictEqual(check);
      });
    }
  }
});

describe("BS5: balance_check is rejected when it is not exactly its two valid fields", () => {
  for (const value of [null, [], "x", 1, true] satisfies Json[]) {
    it(`rejects ${label(value)} at ${CHECK_B}`, () => {
      expectRejectedAt(parseWith([CHECK_B, value]), CHECK_B);
    });
  }

  it("{} gives exactly two issues, at includes_pending and at sign", () => {
    expect(kindsAndPaths(parseWith([CHECK_B, {}]))).toEqual([
      { kind: "invalid-schema", path: PENDING },
      { kind: "invalid-schema", path: SIGN },
    ]);
  });

  it("B without includes_pending is rejected at includes_pending: no default is filled in", () => {
    expectRejectedAt(parseWith([CHECK_B, checkWithout("includes_pending")]), PENDING);
  });

  for (const value of ["false", 0, 1, null] satisfies Json[]) {
    it(`includes_pending rejects ${label(value)}`, () => {
      expectRejectedAt(parseWith([CHECK_B, { ...B, includes_pending: value }]), PENDING);
    });
  }

  it("B without sign is rejected at sign: no default is filled in", () => {
    expectRejectedAt(parseWith([CHECK_B, checkWithout("sign")]), SIGN);
  });

  for (const value of [
    "owed",
    "Owed_negative",
    "debit_negative",
    "",
    -1,
    true,
    null,
  ] satisfies Json[]) {
    it(`sign rejects ${label(value)}`, () => {
      expectRejectedAt(parseWith([CHECK_B, { ...B, sign: value }]), SIGN);
    });
  }

  it("B with an extra key note is rejected at note", () => {
    expectRejectedAt(parseWith([CHECK_B, { ...B, note: "synthetic" }]), `${CHECK_B}.note`);
  });
});

describe("BS6: balance_check_from is a valid calendar date YYYY-MM-DD", () => {
  for (const value of ["2026-03-01", "2028-02-29", "1900-01-01", "9999-12-31"]) {
    it(`accepts ${label(value)} and returns it unchanged`, () => {
      expect(valueOf(parseWith([FROM_1, value])).accounts[1]?.balance_check_from).toBe(value);
    });
  }

  for (const value of [
    "2026-02-30",
    "2027-02-29",
    "2026-3-1",
    "20260301",
    "2026-03-01T00:00:00Z",
    " 2026-03-01",
    "",
    null,
    20260301,
    true,
    ["2026-03-01"],
  ] satisfies Json[]) {
    it(`rejects ${label(value)} at ${FROM_1}`, () => {
      expectRejectedAt(parseWith([FROM_1, value]), FROM_1);
    });
  }
});

describe("BS7: no cross-field check", () => {
  it("B loads on profile-c, which has no balance_type and is named by no bank", () => {
    const input = validConfig();
    expect("balance_type" in (getAt(input, "profiles.profile-c") as object)).toBe(false);
    const config = valueOf(parseWith([CHECK_C, { ...B }]));
    expect(config.profiles["profile-c"]?.balance_check).toEqual(B);
  });

  it("includes_pending true on profile-b loads together with balance_check_from on accounts[1]", () => {
    const check = { ...B, includes_pending: true };
    const config = valueOf(parseWith([CHECK_B, check], [FROM_1, "2026-03-01"]));
    expect(config.profiles["profile-b"]?.balance_check).toEqual(check);
    expect(config.accounts[1]?.balance_check_from).toBe("2026-03-01");
  });

  for (const [value, relation] of [
    ["2026-03-01", "equal to"],
    ["2026-01-01", "before"],
    ["2026-12-31", "after"],
  ] as const) {
    it(`balance_check_from ${value} loads on accounts[0], whose bank has no profile, ${relation} its actual.start_date`, () => {
      expect(getAt(validConfig(), "accounts[0].actual.start_date")).toBe("2026-03-01");
      const config = valueOf(parseWith([FROM_0, value]));
      expect(config.accounts[0]?.balance_check_from).toBe(value);
    });
  }

  for (const [sign, amountSign] of [
    ["owed_positive", "debit_negative"],
    ["owed_negative", "debit_positive"],
  ] as const) {
    it(`sign ${sign} loads with amount_sign ${amountSign} on profile-b`, () => {
      const config = valueOf(
        parseWith([CHECK_B, { ...B, sign }], ["profiles.profile-b.amount_sign", amountSign]),
      );
      expect(config.profiles["profile-b"]?.balance_check).toEqual({ ...B, sign });
      expect(config.profiles["profile-b"]?.amount_sign).toBe(amountSign);
    });
  }
});

describe("BS8: all problems are reported together, and no message contains a value", () => {
  const BAD = [
    [PENDING, "zz-distinct-pending-zz"],
    [SIGN, "zz-distinct-sign-zz"],
    [FROM_0, "zz-distinct-date-zz"],
    [FROM_1, "2031-02-30"],
  ] as const;
  const parseBad = () => parseWith([CHECK_B, {}], ...BAD);

  it("gives exactly four issues, one at each of the four paths", () => {
    expect(kindsAndPaths(parseBad())).toEqual(
      BAD.map(([path]) => ({ kind: "invalid-schema", path })).sort((a, b) =>
        a.path.localeCompare(b.path),
      ),
    );
  });

  it("no issue message and no formatConfigIssues line contains any of the values", () => {
    const issues = issuesOf(parseBad());
    // Each value must have reached its own rule; otherwise this test would show nothing.
    for (const [path] of BAD) expect(issues.map((i) => i.path)).toContain(path);
    const texts = [...issues.map((i) => i.message), ...formatConfigIssues({ issues }).split("\n")];
    for (const [, value] of BAD) for (const text of texts) expect(text).not.toContain(value);
  });
});
