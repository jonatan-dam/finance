// T060 config: property-test invariants for the Actual sync options (src/config/SPEC.md § Invariants ›
// Property-test invariants (T060); criterion AS12). The rest of each config is the synthetic valid
// fixture. Generated accounts: 1–4, on bank-a and bank-b, each mapped or not, with account_id values from
// a small set so that repeats occur, and valid and invalid start_date values. Generated work_dir strings
// are built from "/", ".", "..", "*", letters, non-ASCII letters, whitespace and control characters.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigIssue, ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const WORK_DIR = "actual.work_dir";
const MAX_STEP_TIMEOUT_MS = 2147483647;
/** Property runs parse whole configs; give them room on a slow machine. */
const TIMEOUT_MS = 60_000;

// ---- Generators ----

/** account_id values with their validity by the SPEC row (a non-empty JSON string). */
const ACCOUNT_IDS: readonly (readonly [Json, boolean])[] = [
  ["synthetic-actual-account-1", true],
  ["synthetic-actual-account-2", true],
  ["a", true],
  ["A", true],
  ["a ", true],
  [" ", true],
  ["acc-001", true],
  ["Konto ø", true],
  ["", false],
  [null, false],
  [1, false],
];
const VALID_ACCOUNT_IDS = ACCOUNT_IDS.filter(([, ok]) => ok).map(([id]) => id as string);

/** start_date values with their validity (YYYY-MM-DD and a real calendar date). */
const START_DATES: readonly (readonly [Json, boolean])[] = [
  ["2026-03-01", true],
  ["2024-02-29", true],
  ["2026-12-31", true],
  ["2000-01-01", true],
  ["2026-02-30", false],
  ["2025-02-29", false],
  ["2026-3-1", false],
  ["2026-13-01", false],
  ["", false],
  [null, false],
  [20260301, false],
];
const VALID_START_DATES = START_DATES.filter(([, ok]) => ok).map(([d]) => d as string);

type GenAccount = {
  readonly bank: "bank-a" | "bank-b";
  /** Absent when the account is not mapped. */
  readonly mapping?: {
    readonly id: readonly [Json, boolean];
    readonly date: readonly [Json, boolean];
  };
};

const mappingArb = fc.record({
  id: fc.constantFrom(...ACCOUNT_IDS),
  date: fc.constantFrom(...START_DATES),
});
const validMappingArb = fc.record({
  id: fc.constantFrom(...VALID_ACCOUNT_IDS).map((id) => [id, true] as const),
  date: fc.constantFrom(...VALID_START_DATES).map((d) => [d, true] as const),
});

function accountsArb(mapping: fc.Arbitrary<NonNullable<GenAccount["mapping"]>>) {
  return fc.array(
    fc.record(
      { bank: fc.constantFrom("bank-a" as const, "bank-b" as const), mapping },
      { requiredKeys: ["bank"] },
    ),
    { minLength: 1, maxLength: 4 },
  );
}

/** Integers for the two run settings, with their validity per field. */
const MAX_DELETES_VALUES: readonly (readonly [Json, boolean])[] = [
  [0, true],
  [1, true],
  [10, true],
  [Number.MAX_SAFE_INTEGER, true],
  [-1, false],
  [1.5, false],
  [Number.MAX_SAFE_INTEGER + 1, false],
  ["10", false],
  [null, false],
  [true, false],
];
const STEP_TIMEOUT_VALUES: readonly (readonly [Json, boolean])[] = [
  [1, true],
  [60000, true],
  [MAX_STEP_TIMEOUT_MS, true],
  [0, false],
  [-1, false],
  [1.5, false],
  [MAX_STEP_TIMEOUT_MS + 1, false],
  ["60000", false],
  [null, false],
  [false, false],
];

/** Pieces of generated work_dir strings. */
const WORK_DIR_PIECES = [
  "/",
  "/",
  ".",
  "..",
  "...",
  "*",
  "a",
  "b",
  "Z",
  "ø",
  "é",
  "日",
  " ",
  "\t",
  "\n",
  "\r",
  "\u000b",
  "\u0000",
  "\u001f",
  "\u007f",
  "\u0080",
  "\u0085",
  "\u009f",
  "\u00a0",
  "\u2028",
  "\u3000",
  "\ufeff",
] as const;
const VALID_WORK_DIR_PIECES = ["/", ".", "...", "a", "b", "Z", "ø", "é", "日", "-", "_"] as const;

const workDirArb: fc.Arbitrary<string> = fc.oneof(
  fc.array(fc.constantFrom(...WORK_DIR_PIECES), { maxLength: 10 }).map((p) => p.join("")),
  fc.array(fc.constantFrom(...WORK_DIR_PIECES), { maxLength: 10 }).map((p) => `/${p.join("")}`),
);

/** SPEC: JavaScript's \s, or a character in U+0000–U+001F or U+007F–U+009F. */
function hasWhitespaceOrControl(s: string): boolean {
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (/\s/u.test(ch) || code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** The work directory rule of § Actual sync options, read directly from the SPEC text. */
function meetsWorkDirRule(s: string): boolean {
  return (
    s.startsWith("/") &&
    !s.split("/").includes("..") &&
    !s.includes("*") &&
    !hasWhitespaceOrControl(s)
  );
}

const validWorkDirArb: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...VALID_WORK_DIR_PIECES), { maxLength: 10 })
  .map((p) => `/${p.join("")}`)
  .filter(meetsWorkDirRule);

// ---- Building configs ----

/**
 * The fixture with the generated accounts (acc-001, acc-002, …) in place of its own. Both loans then
 * detect payments from acc-001, so the config stays valid with a single account.
 */
function configWithAccounts(accounts: readonly GenAccount[]): JsonObject {
  const c = validConfig();
  c.accounts = accounts.map((a, i): JsonObject => {
    const account: JsonObject = {
      id: `acc-00${String(i + 1)}`,
      bank: a.bank,
      nickname: `synthetic ${String(i + 1)}`,
      kind: "checking",
      on_budget: true,
    };
    if (a.mapping !== undefined)
      account.actual = { account_id: a.mapping.id[0], start_date: a.mapping.date[0] };
    return account;
  });
  setAt(c, "loans[0].detection.from_account", "acc-001");
  setAt(c, "loans[1].detection.from_account", "acc-001");
  return c;
}

const parse = (c: JsonObject): ConfigResult<InstanceConfig> => parseConfig(c, FILE);

const accountIdPath = (i: number) => `accounts[${String(i)}].actual.account_id`;

/** Indexes of mapped accounts whose valid account_id an earlier mapped account already has. */
function repeatIndexes(accounts: readonly GenAccount[]): number[] {
  const seen = new Set<string>();
  const repeats: number[] = [];
  accounts.forEach((a, i) => {
    if (a.mapping === undefined || !a.mapping.id[1]) return;
    const id = a.mapping.id[0] as string;
    if (seen.has(id)) repeats.push(i);
    seen.add(id);
  });
  return repeats;
}

const sortedIssues = (issues: readonly ConfigIssue[]) =>
  issues.map((i) => `${i.kind}|${i.path}|${i.message}`).sort();

/** A shallow copy of `o` without `key`. */
const without = (o: object, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

const issuesOrNone = (result: ConfigResult<InstanceConfig>): readonly ConfigIssue[] =>
  result.ok ? [] : result.error.issues;

// ---- Invariants ----

describe("AS12 / T060 invariant 1: every ok config has valid mappings with pairwise different ids and run settings in range", () => {
  it(
    "ok exactly when every mapping, both integers and the each-account-once rule hold; then the returned values meet them",
    () => {
      fc.assert(
        fc.property(
          accountsArb(mappingArb),
          fc.constantFrom(...MAX_DELETES_VALUES),
          fc.constantFrom(...STEP_TIMEOUT_VALUES),
          (accounts, [maxDeletes, maxDeletesOk], [stepTimeout, stepTimeoutOk]) => {
            const c = configWithAccounts(accounts);
            setAt(c, "actual.max_deletes_per_account", maxDeletes);
            setAt(c, "actual.step_timeout_ms", stepTimeout);
            const result = parse(c);

            const mappingsOk = accounts.every(
              (a) => a.mapping === undefined || (a.mapping.id[1] && a.mapping.date[1]),
            );
            const expectedOk =
              mappingsOk && repeatIndexes(accounts).length === 0 && maxDeletesOk && stepTimeoutOk;
            expect(result.ok).toBe(expectedOk);
            if (!result.ok) return;

            const config = result.value;
            const ids: string[] = [];
            config.accounts.forEach((account, i) => {
              const mapping = accounts[i]?.mapping;
              if (mapping === undefined) {
                expect("actual" in account).toBe(false);
                return;
              }
              const actual = account.actual;
              expect(actual).toEqual({ account_id: mapping.id[0], start_date: mapping.date[0] });
              expect(typeof actual?.account_id === "string" && actual.account_id.length > 0).toBe(
                true,
              );
              if (actual !== undefined) ids.push(actual.account_id);
            });
            expect(new Set(ids).size).toBe(ids.length);

            const settings: Readonly<Record<string, unknown>> = config.actual;
            const md = settings.max_deletes_per_account;
            const st = settings.step_timeout_ms;
            expect(Number.isSafeInteger(md) && (md as number) >= 0).toBe(true);
            expect(
              Number.isInteger(st) && (st as number) >= 1 && (st as number) <= MAX_STEP_TIMEOUT_MS,
            ).toBe(true);
          },
        ),
      );
    },
    TIMEOUT_MS,
  );
});

describe("AS12 / T060 invariant 2: a work_dir is ok exactly by the work directory rule", () => {
  it(
    "ok: s meets the rule and is returned exactly; not ok: exactly one issue, at actual.work_dir",
    () => {
      fc.assert(
        fc.property(workDirArb, (s) => {
          const result = parse(setAt(validConfig(), WORK_DIR, s));
          expect(result.ok).toBe(meetsWorkDirRule(s));
          if (result.ok) {
            expect(s.length).toBeGreaterThan(0);
            const settings: Readonly<Record<string, unknown>> = result.value.actual;
            expect(settings.work_dir).toBe(s);
          } else {
            expect(result.error.issues.map(({ kind, path }) => ({ kind, path }))).toEqual([
              { kind: "invalid-schema", path: WORK_DIR },
            ]);
          }
        }),
      );
    },
    TIMEOUT_MS,
  );
});

describe("AS12 / T060 invariant 3: inserting a forbidden character, or appending /.., breaks a valid work_dir", () => {
  const INSERTED = ["*", " ", "\t", "\n", "\u0000", "\u00a0"] as const;

  it(
    "the generated valid work_dir values load (control)",
    () => {
      fc.assert(
        fc.property(validWorkDirArb, (s) => {
          const settings: Readonly<Record<string, unknown>> = valueOf(
            parse(setAt(validConfig(), WORK_DIR, s)),
          ).actual;
          expect(settings.work_dir).toBe(s);
        }),
      );
    },
    TIMEOUT_MS,
  );

  it(
    "inserting any one of *, a space, a tab, \\n, U+0000 or U+00A0 at any position gives an issue at actual.work_dir",
    () => {
      fc.assert(
        fc.property(validWorkDirArb, fc.constantFrom(...INSERTED), fc.nat(), (s, ch, at) => {
          const pos = at % (s.length + 1);
          const broken = s.slice(0, pos) + ch + s.slice(pos);
          const issues = issuesOf(parse(setAt(validConfig(), WORK_DIR, broken)));
          expect(issues.map((i) => i.path)).toContain(WORK_DIR);
        }),
      );
    },
    TIMEOUT_MS,
  );

  it(
    "appending /.. gives an issue at actual.work_dir",
    () => {
      fc.assert(
        fc.property(validWorkDirArb, (s) => {
          const issues = issuesOf(parse(setAt(validConfig(), WORK_DIR, `${s}/..`)));
          expect(issues.map((i) => i.path)).toContain(WORK_DIR);
        }),
      );
    },
    TIMEOUT_MS,
  );
});

describe("AS12 / T060 invariant 4: repeat issues are exactly at the later accounts with an already used id", () => {
  it(
    "with all account_id values valid, the account_id issues are at the repeats only, mapped − distinct of them",
    () => {
      const validIdMappingArb = fc.record({
        id: fc.constantFrom(...VALID_ACCOUNT_IDS).map((id) => [id, true] as const),
        date: fc.constantFrom(...START_DATES),
      });
      fc.assert(
        fc.property(accountsArb(validIdMappingArb), (accounts) => {
          const issues = issuesOrNone(parse(configWithAccounts(accounts)));
          const idPaths = issues.map((i) => i.path).filter((p) => p.endsWith(".actual.account_id"));

          const mappedIds = accounts.flatMap((a) =>
            a.mapping === undefined ? [] : [a.mapping.id[0] as string],
          );
          expect(idPaths).toHaveLength(mappedIds.length - new Set(mappedIds).size);
          expect([...idPaths].sort()).toEqual(repeatIndexes(accounts).map(accountIdPath).sort());

          // The first account with each id has no issue at its account_id.
          const firsts = new Map<string, number>();
          accounts.forEach((a, i) => {
            const id = a.mapping?.id[0] as string | undefined;
            if (id !== undefined && !firsts.has(id)) firsts.set(id, i);
          });
          for (const i of firsts.values()) expect(idPaths).not.toContain(accountIdPath(i));
        }),
      );
    },
    TIMEOUT_MS,
  );
});

describe("AS12 / T060 invariant 5: removing a mapping or encryption_password_ref keeps a valid config valid and changes nothing else", () => {
  /** Valid accounts: valid mappings with pairwise different ids. */
  const validAccountsArb = accountsArb(validMappingArb).filter(
    (accounts) => repeatIndexes(accounts).length === 0,
  );

  it(
    "removing actual from any account",
    () => {
      fc.assert(
        fc.property(validAccountsArb, fc.nat(), fc.boolean(), (accounts, pick, withPassword) => {
          const c = configWithAccounts(accounts);
          if (withPassword)
            setAt(c, "actual.encryption_password_ref", "secret:actual-encryption-password");
          const before = valueOf(parse(c));
          const i = pick % accounts.length;
          const removed = structuredClone(c);
          const list = removed.accounts as JsonObject[];
          if (list[i] !== undefined && Object.hasOwn(list[i], "actual"))
            deleteAt(removed, `accounts[${String(i)}].actual`);
          const after = valueOf(parse(removed));

          expect("actual" in (after.accounts[i] ?? {})).toBe(false);
          const expectedAccounts = before.accounts.map((a, j) =>
            j === i ? without(a, "actual") : a,
          );
          expect(after.accounts).toEqual(expectedAccounts);
          expect({ ...after, accounts: [] }).toEqual({ ...before, accounts: [] });
        }),
      );
    },
    TIMEOUT_MS,
  );

  it(
    "removing encryption_password_ref",
    () => {
      fc.assert(
        fc.property(validAccountsArb, (accounts) => {
          const c = configWithAccounts(accounts);
          setAt(c, "actual.encryption_password_ref", "secret:actual-encryption-password");
          const before = valueOf(parse(c));
          deleteAt(c, "actual.encryption_password_ref");
          const after = valueOf(parse(c));

          expect("encryption_password_ref" in after.actual).toBe(false);
          expect(after.actual).toEqual(without(before.actual, "encryption_password_ref"));
          expect({ ...after, actual: {} }).toEqual({ ...before, actual: {} });
        }),
      );
    },
    TIMEOUT_MS,
  );
});

describe("AS12 / T060 invariant 6: validity does not depend on start_date values", () => {
  it(
    "changing a valid start_date to another valid date adds or removes no issue",
    () => {
      fc.assert(
        fc.property(
          accountsArb(mappingArb),
          fc.nat(),
          fc.constantFrom(...VALID_START_DATES),
          (accounts, pick, newDate) => {
            const candidates = accounts.flatMap((a, i) => (a.mapping?.date[1] === true ? [i] : []));
            fc.pre(candidates.length > 0);
            const i = candidates[pick % candidates.length] ?? 0;
            const c = configWithAccounts(accounts);
            const before = issuesOrNone(parse(c));
            setAt(c, `accounts[${String(i)}].actual.start_date`, newDate);
            const after = issuesOrNone(parse(c));
            expect(sortedIssues(after)).toEqual(sortedIssues(before));
          },
        ),
      );
    },
    TIMEOUT_MS,
  );

  it(
    "every mapped account may share its start_date with any other account or a loan",
    () => {
      fc.assert(
        fc.property(
          accountsArb(validMappingArb).filter((a) => repeatIndexes(a).length === 0),
          (accounts) => {
            const c = configWithAccounts(accounts);
            // The same date as loans[0].start_date of the fixture, on every mapped account.
            const loanStart = (c.loans as JsonObject[])[0]?.start_date as string;
            accounts.forEach((a, i) => {
              if (a.mapping !== undefined)
                setAt(c, `accounts[${String(i)}].actual.start_date`, loanStart);
            });
            expect(parse(c).ok).toBe(true);
          },
        ),
      );
    },
    TIMEOUT_MS,
  );
});
