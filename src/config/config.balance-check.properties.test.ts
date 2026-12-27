// T087 config, criterion BS10: property-test invariants for the balance check options
// (src/config/SPEC.md § Invariants › Property-test invariants (T087)). The generators cover balance_check
// absent, valid and with invalid fields on both profiles of fixtures/config/valid.json, and
// balance_check_from absent, valid and invalid on both accounts. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const DAY_MS = 86_400_000;

const PROFILES = ["profile-b", "profile-c"] as const;
type ProfileKey = (typeof PROFILES)[number];
const ACCOUNTS = [0, 1] as const;
type AccountIndex = (typeof ACCOUNTS)[number];

const SIGNS = ["owed_negative", "owed_positive"] as const;
const AMOUNT_SIGNS = ["debit_negative", "debit_positive"] as const;
const KINDS = ["checking", "savings", "credit_card", "other"] as const;

// ---- Reference rules (SPEC § Validation rules (T087)) ----

const isSign = (x: unknown) => (SIGNS as readonly unknown[]).includes(x);

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** True when `value` is a `YYYY-MM-DD` string naming a real calendar day. */
function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= (m === 2 && isLeap(y) ? 29 : (DAYS_IN_MONTH[m - 1] as number));
}

/** Paths of the issues that the rules give for one `balance_check` object at `base`. */
function checkIssues(base: string, check: JsonObject): string[] {
  const paths: string[] = [];
  if (typeof check.includes_pending !== "boolean") paths.push(`${base}.includes_pending`);
  if (!isSign(check.sign)) paths.push(`${base}.sign`);
  for (const key of Object.keys(check))
    if (key !== "includes_pending" && key !== "sign") paths.push(`${base}.${key}`);
  return paths;
}

// ---- Generators ----

/** The generated parts of a config; an undefined part is absent from the input. */
type Parts = {
  readonly check: Readonly<Record<ProfileKey, JsonObject | undefined>>;
  readonly from: readonly [Json | undefined, Json | undefined];
  readonly amountSign: Readonly<Record<ProfileKey, string>>;
  /** Of profile-c only: the bank that names profile-b requires its balance_type. */
  readonly balanceType: string | undefined;
  readonly kind: readonly [string, string];
  /** `accounts[0].actual.start_date`. */
  readonly start: string;
};

const isoOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const daysArb = (first: number, last: number) =>
  fc.integer({ min: first / DAY_MS, max: last / DAY_MS }).map(isoOf);
/** Valid dates from 1900 to 9999; dates in 2026 are common, so both orders of two dates occur often. */
const validDateArb: fc.Arbitrary<string> = fc.oneof(
  daysArb(Date.UTC(1900, 0, 1), Date.UTC(9999, 11, 31)),
  daysArb(Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 31)),
  fc.constantFrom("1900-01-01", "2000-02-29", "2026-03-01", "2028-02-29", "9999-12-31"),
);
const invalidDateArb: fc.Arbitrary<Json> = fc.oneof(
  fc.constantFrom<Json[]>(
    "2026-02-30",
    "2027-02-29",
    "2100-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-01-00",
    "2026-3-1",
    "20260301",
    "",
    null,
    true,
    20260301,
    [],
    {},
  ),
  validDateArb.map((date) => ` ${date}`),
  validDateArb.map((date) => `${date}T00:00:00Z`),
);

const signArb = fc.constantFrom(...SIGNS);
/** Plain objects, as JSON.parse gives them, so toStrictEqual compares only the fields. */
const validCheckArb: fc.Arbitrary<JsonObject> = fc.record(
  { includes_pending: fc.boolean(), sign: signArb },
  { noNullPrototype: true },
);

const mostly = (valid: fc.Arbitrary<Json>, invalid: fc.Arbitrary<Json>): fc.Arbitrary<Json> =>
  fc.oneof({ weight: 3, arbitrary: valid }, { weight: 1, arbitrary: invalid });

/** An object whose fields are each valid, invalid or missing, now and then with an unknown key. */
const mixedCheckArb: fc.Arbitrary<JsonObject> = fc
  .tuple(
    fc.option(
      mostly(fc.boolean(), fc.constantFrom<Json[]>("true", "false", 0, 1, null, "", [], {})),
      { nil: undefined, freq: 7 },
    ),
    fc.option(
      mostly(
        signArb,
        fc.constantFrom<Json[]>("owed", "Owed_negative", "debit_negative", "", -1, true, null, []),
      ),
      { nil: undefined, freq: 7 },
    ),
    fc.constantFrom(undefined, undefined, undefined, "synthetic"),
  )
  .map(([includes_pending, sign, note]) => ({
    ...(includes_pending === undefined ? {} : { includes_pending }),
    ...(sign === undefined ? {} : { sign }),
    ...(note === undefined ? {} : { note }),
  }));

const optional = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> =>
  fc.option(arb, { nil: undefined, freq: 2 });

const amountSignArb = fc.constantFrom(...AMOUNT_SIGNS);
const balanceTypeArb = fc.constantFrom("ITAV", "ITBD", "CLBD", "synthetic-type");
const kindArb = fc.constantFrom(...KINDS);

const partsArb = (
  checkArb: fc.Arbitrary<JsonObject>,
  fromArb: fc.Arbitrary<Json>,
): fc.Arbitrary<Parts> =>
  fc.record({
    check: fc.record({ "profile-b": optional(checkArb), "profile-c": optional(checkArb) }),
    from: fc.tuple(optional(fromArb), optional(fromArb)),
    amountSign: fc.record({ "profile-b": amountSignArb, "profile-c": amountSignArb }),
    balanceType: optional(balanceTypeArb),
    kind: fc.tuple(kindArb, kindArb),
    start: validDateArb,
  });

/** Each new field absent or valid. */
const validPartsArb = partsArb(validCheckArb, validDateArb);
/** Each new field absent, valid or invalid. */
const mixedPartsArb = partsArb(
  fc.oneof({ weight: 2, arbitrary: validCheckArb }, { weight: 1, arbitrary: mixedCheckArb }),
  mostly(validDateArb, invalidDateArb),
);

// ---- Building and reading configs ----

/** The synthetic fixture with the generated parts. */
function configOf(parts: Parts): JsonObject {
  const c = validConfig();
  for (const key of PROFILES) {
    setAt(c, `profiles.${key}.amount_sign`, parts.amountSign[key]);
    const check = parts.check[key];
    if (check !== undefined) setAt(c, `profiles.${key}.balance_check`, structuredClone(check));
  }
  if (parts.balanceType !== undefined)
    setAt(c, "profiles.profile-c.balance_type", parts.balanceType);
  for (const i of ACCOUNTS) {
    setAt(c, `accounts[${String(i)}].kind`, parts.kind[i]);
    const from = parts.from[i];
    if (from !== undefined)
      setAt(c, `accounts[${String(i)}].balance_check_from`, structuredClone(from));
  }
  setAt(c, "accounts[0].actual.start_date", parts.start);
  return c;
}

const parse = (parts: Parts): ConfigResult<InstanceConfig> => parseConfig(configOf(parts), FILE);

const withCheck = (parts: Parts, key: ProfileKey, check: JsonObject | undefined): Parts => ({
  ...parts,
  check: { ...parts.check, [key]: check },
});
const withFrom = (parts: Parts, i: AccountIndex, from: Json | undefined): Parts => ({
  ...parts,
  from: i === 0 ? [from, parts.from[1]] : [parts.from[0], from],
});

type Found = { readonly kind: string; readonly path: string };
const byPath = (a: Found, b: Found) => a.path.localeCompare(b.path);

/** The issues of the parts that break their own rule, sorted by path: the only ones the SPEC allows. */
function expectedIssues(parts: Parts): Found[] {
  const paths: string[] = [];
  for (const key of PROFILES) {
    const check = parts.check[key];
    if (check !== undefined) paths.push(...checkIssues(`profiles.${key}.balance_check`, check));
  }
  for (const i of ACCOUNTS) {
    const from = parts.from[i];
    if (from !== undefined && !isValidDate(from))
      paths.push(`accounts[${String(i)}].balance_check_from`);
  }
  return paths.map((path) => ({ kind: "invalid-schema", path })).sort(byPath);
}

/** Kind and path of every issue, sorted by path; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): Found[] =>
  result.ok
    ? []
    : issuesOf(result)
        .map(({ kind, path }) => ({ kind, path }))
        .sort(byPath);

/** A shallow copy of `o` without `key`. */
const without = (o: object, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

/** A property must not pass because one kind of case never occurred. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

// ---- Invariants ----

describe("BS10 property: in every ok config, each new field is absent or valid", () => {
  it("balance_check has exactly a boolean and one of the two signs; balance_check_from is a valid date", () => {
    const seen = { check: 0, noCheck: 0, from: 0, noFrom: 0, rejected: 0 };
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        for (const profile of Object.values(result.value.profiles)) {
          if (!("balance_check" in profile)) {
            seen.noCheck += 1;
            continue;
          }
          seen.check += 1;
          const check = profile.balance_check as Record<string, unknown>;
          expect(Object.keys(check).sort()).toEqual(["includes_pending", "sign"]);
          expect(typeof check.includes_pending).toBe("boolean");
          expect(isSign(check.sign), String(check.sign)).toBe(true);
        }
        for (const account of result.value.accounts) {
          if (!("balance_check_from" in account)) {
            seen.noFrom += 1;
            continue;
          }
          seen.from += 1;
          expect(isValidDate(account.balance_check_from), account.balance_check_from).toBe(true);
        }
      }),
    );
    expectAllSeen(seen);
  });
});

describe("BS10 property: the new fields are returned exactly as in the input", () => {
  it("present with the same value, or absent", () => {
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const config = valueOf(parse(parts));
        for (const key of PROFILES) {
          const profile = config.profiles[key];
          if (profile === undefined) throw new Error(`${key} is not in the returned config`);
          expect("balance_check" in profile).toBe(parts.check[key] !== undefined);
          expect(profile.balance_check).toStrictEqual(parts.check[key]);
        }
        for (const i of ACCOUNTS) {
          const account = config.accounts[i];
          if (account === undefined) throw new Error(`accounts[${String(i)}] is not returned`);
          expect("balance_check_from" in account).toBe(parts.from[i] !== undefined);
          expect(account.balance_check_from).toBe(parts.from[i]);
        }
      }),
    );
  });
});

describe("BS10 property: removing a new field from a valid config changes nothing else", () => {
  for (const key of PROFILES) {
    it(`without balance_check on ${key} the config is valid, and only that key is gone`, () => {
      fc.assert(
        fc.property(validPartsArb, validCheckArb, (parts, check) => {
          const before = valueOf(parse(withCheck(parts, key, check)));
          const after = valueOf(parse(withCheck(parts, key, undefined)));
          expect(after).toStrictEqual({
            ...before,
            profiles: {
              ...before.profiles,
              [key]: without(before.profiles[key] as object, "balance_check"),
            },
          });
        }),
      );
    });
  }

  for (const i of ACCOUNTS) {
    it(`without balance_check_from on accounts[${String(i)}] the config is valid, and only that key is gone`, () => {
      fc.assert(
        fc.property(validPartsArb, validDateArb, (parts, from) => {
          const before = valueOf(parse(withFrom(parts, i, from)));
          const after = valueOf(parse(withFrom(parts, i, undefined)));
          expect(after).toStrictEqual({
            ...before,
            accounts: before.accounts.map((account, j) =>
              j === i ? without(account, "balance_check_from") : account,
            ),
          });
        }),
      );
    });
  }
});

describe("BS10 property: any other JSON value in a field of a valid balance_check gives exactly one issue", () => {
  const jsonArb = fc.jsonValue().map((value) => value as Json);
  const profileArb = fc.constantFrom(...PROFILES);

  it("a value other than the two signs, set as sign, gives one issue, at that sign", () => {
    const valueArb = fc
      .oneof(
        jsonArb,
        fc.constantFrom<Json[]>("owed", "OWED_NEGATIVE", " owed_positive", "debit_negative", -1),
        signArb.map((sign) => [sign]),
      )
      .filter((value) => !isSign(value));
    fc.assert(
      fc.property(
        validPartsArb,
        profileArb,
        validCheckArb,
        valueArb,
        (parts, key, check, value) => {
          const result = parse(withCheck(parts, key, { ...check, sign: value }));
          expect(foundIssues(result)).toEqual([
            { kind: "invalid-schema", path: `profiles.${key}.balance_check.sign` },
          ]);
        },
      ),
    );
  });

  it("a value other than true and false, set as includes_pending, gives one issue, at that field", () => {
    const valueArb = fc
      .oneof(jsonArb, fc.constantFrom<Json[]>("true", "false", 0, 1, null, [true]))
      .filter((value) => typeof value !== "boolean");
    fc.assert(
      fc.property(
        validPartsArb,
        profileArb,
        validCheckArb,
        valueArb,
        (parts, key, check, value) => {
          const result = parse(withCheck(parts, key, { ...check, includes_pending: value }));
          expect(foundIssues(result)).toEqual([
            { kind: "invalid-schema", path: `profiles.${key}.balance_check.includes_pending` },
          ]);
        },
      ),
    );
  });
});

describe("BS10 property: validity does not depend on how the values relate to each other", () => {
  /** Replaces one part by another value that is valid by its own rule. */
  type Change = { readonly name: string; readonly apply: (parts: Parts) => Parts };
  const profileArb = fc.constantFrom(...PROFILES);
  const accountArb = fc.constantFrom(...ACCOUNTS);

  // Only a new field that is valid already is changed; an invalid one keeps its issue.
  const checkChangeArb: fc.Arbitrary<Change> = fc
    .tuple(profileArb, validCheckArb)
    .map(([key, check]) => ({
      name: "balance_check",
      apply: (parts) => {
        const old = parts.check[key];
        return old === undefined || checkIssues("", old).length > 0
          ? parts
          : withCheck(parts, key, check);
      },
    }));
  const fromChangeArb: fc.Arbitrary<Change> = fc
    .tuple(accountArb, validDateArb)
    .map(([i, from]) => ({
      name: "balance_check_from",
      apply: (parts) => (isValidDate(parts.from[i]) ? withFrom(parts, i, from) : parts),
    }));
  const amountSignChangeArb: fc.Arbitrary<Change> = fc
    .tuple(profileArb, amountSignArb)
    .map(([key, amountSign]) => ({
      name: "amount_sign",
      apply: (parts) => ({ ...parts, amountSign: { ...parts.amountSign, [key]: amountSign } }),
    }));
  const balanceTypeChangeArb: fc.Arbitrary<Change> = optional(balanceTypeArb).map(
    (balanceType) => ({
      name: "balance_type of profile-c",
      apply: (parts) => ({ ...parts, balanceType }),
    }),
  );
  const kindChangeArb: fc.Arbitrary<Change> = fc.tuple(accountArb, kindArb).map(([i, kind]) => ({
    name: "kind",
    apply: (parts) => ({
      ...parts,
      kind: i === 0 ? [kind, parts.kind[1]] : [parts.kind[0], kind],
    }),
  }));
  const startChangeArb: fc.Arbitrary<Change> = validDateArb.map((start) => ({
    name: "actual.start_date",
    apply: (parts) => ({ ...parts, start }),
  }));
  const changeArb = fc.oneof(
    checkChangeArb,
    fromChangeArb,
    amountSignChangeArb,
    balanceTypeChangeArb,
    kindChangeArb,
    startChangeArb,
  );

  it("the issues are exactly the fields that break their own rule, before and after changing a valid value", () => {
    const seen: Record<string, number> = {
      ok: 0,
      rejected: 0,
      balance_check: 0,
      balance_check_from: 0,
      amount_sign: 0,
      "balance_type of profile-c": 0,
      kind: 0,
      "actual.start_date": 0,
    };
    // Every field must also have been invalid at least once, on both profiles and both accounts.
    for (const key of PROFILES)
      for (const field of ["includes_pending", "sign", "note"])
        seen[`profiles.${key}.balance_check.${field}`] = 0;
    for (const i of ACCOUNTS) seen[`accounts[${String(i)}].balance_check_from`] = 0;
    const count = (name: string) => {
      seen[name] = (seen[name] ?? 0) + 1;
    };
    fc.assert(
      fc.property(mixedPartsArb, changeArb, (parts, change) => {
        const changed = change.apply(parts);
        const expected = expectedIssues(parts);
        count(expected.length === 0 ? "ok" : "rejected");
        for (const { path } of expected) count(path);
        if (JSON.stringify(changed) !== JSON.stringify(parts)) count(change.name);
        expect(foundIssues(parse(parts))).toEqual(expected);
        expect(foundIssues(parse(changed))).toEqual(expected);
      }),
    );
    expectAllSeen(seen);
  });
});
