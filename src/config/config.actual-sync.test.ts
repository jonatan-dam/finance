// T060 config: the Actual sync options (src/config/SPEC.md § Acceptance criteria › Actual sync options,
// AS1–AS10; AS11 is in config.actual-sync-types.test.ts, AS12 in config.actual-sync.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json as AS1 changes it: `actual` has
// max_deletes_per_account 10, work_dir "/run/example-app/actual" and step_timeout_ms 60000, and no
// encryption_password_ref; accounts[0] (acc-001) has the mapping A, accounts[1] (acc-002) has none.
// Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

/** The mapping of accounts[0] in the fixture (AS1). */
const A = { account_id: "synthetic-actual-account-1", start_date: "2026-03-01" } as const;

/** The "third account" of the criteria. */
const THIRD_ACCOUNT: JsonObject = {
  id: "acc-003",
  bank: "bank-a",
  nickname: "spare",
  kind: "savings",
  on_budget: true,
};

const ACCOUNT_ID_0 = "accounts[0].actual.account_id";
const ACCOUNT_ID_1 = "accounts[1].actual.account_id";
const ACCOUNT_ID_2 = "accounts[2].actual.account_id";
const START_DATE_0 = "accounts[0].actual.start_date";
const MAX_DELETES = "actual.max_deletes_per_account";
const STEP_TIMEOUT = "actual.step_timeout_ms";
const WORK_DIR = "actual.work_dir";
const PASSWORD_REF = "actual.encryption_password_ref";

type Edit = readonly [path: string, value: Json | undefined];

/** The fixture with each [path, value] applied in order; `undefined` deletes the key. */
function configWith(...edits: Edit[]): JsonObject {
  const c = validConfig();
  for (const [path, value] of edits) {
    if (value === undefined) deleteAt(c, path);
    else setAt(c, path, value);
  }
  return c;
}

function parseWith(...edits: Edit[]): ConfigResult<InstanceConfig> {
  return parseConfig(configWith(...edits), FILE);
}

/** The fixture with the third account appended, then the edits applied. */
function parseWithThirdAccount(...edits: Edit[]): ConfigResult<InstanceConfig> {
  return parseWith(["accounts[2]", structuredClone(THIRD_ACCOUNT)], ...edits);
}

const pathsOf = (result: ConfigResult<InstanceConfig>) => issuesOf(result).map((i) => i.path);

/** The returned `actual` section as plain data, so fields the stub types leave optional can be read. */
const actualOf = (result: ConfigResult<InstanceConfig>): Readonly<Record<string, unknown>> =>
  valueOf(result).actual;

/** Asserts exactly one issue, `invalid-schema`, at `path`. */
function expectSingleIssueAt(result: ConfigResult<InstanceConfig>, path: string): void {
  expect(issuesOf(result).map(({ kind, path: p }) => ({ kind, path: p }))).toEqual([
    { kind: "invalid-schema", path },
  ]);
}

describe("AS1: fixture and example", () => {
  it("config/example.json carries all four new actual fields and a mapping on at least one account but not on all", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    const actual = raw.actual as JsonObject;
    for (const key of [
      "max_deletes_per_account",
      "work_dir",
      "encryption_password_ref",
      "step_timeout_ms",
    ]) {
      expect(Object.hasOwn(actual, key), `example actual.${key}`).toBe(true);
    }
    const accounts = raw.accounts as JsonObject[];
    const mapped = accounts.filter((a) => Object.hasOwn(a, "actual")).length;
    expect(mapped).toBeGreaterThanOrEqual(1);
    expect(mapped).toBeLessThan(accounts.length);
  });

  it("config/example.json loads with ok: true and returns the four fields and its mappings", () => {
    const raw = readJson("config/example.json") as JsonObject;
    const result = loadConfig(repoPath("config/example.json"));
    const config = valueOf(result);
    const rawActual = raw.actual as JsonObject;
    expect(config.actual).toMatchObject({
      max_deletes_per_account: rawActual.max_deletes_per_account,
      work_dir: rawActual.work_dir,
      encryption_password_ref: rawActual.encryption_password_ref,
      step_timeout_ms: rawActual.step_timeout_ms,
    });
    const rawAccounts = raw.accounts as JsonObject[];
    config.accounts.forEach((account, i) => {
      const rawAccount = rawAccounts[i] ?? {};
      if (Object.hasOwn(rawAccount, "actual")) expect(account.actual).toEqual(rawAccount.actual);
      else expect("actual" in account).toBe(false);
    });
  });
});

describe("AS2: mapping accepted", () => {
  it("the fixture loads; accounts[0].actual deep-equals A and accounts[1] has no actual key", () => {
    const config = valueOf(parseWith());
    expect(config.accounts[0]?.actual).toEqual(A);
    const second = config.accounts[1];
    expect(second?.id).toBe("acc-002");
    expect(second !== undefined && "actual" in second).toBe(false);
  });

  const ids: [string, string][] = [
    ['" " (a single space)', " "],
    ['"x"', "x"],
    ["a string of 300 a", "a".repeat(300)],
    ['"Konto ø"', "Konto ø"],
    ['"acc-001" (the app\'s own account id)', "acc-001"],
  ];
  for (const [name, id] of ids) {
    it(`account_id ${name} loads and is returned unchanged`, () => {
      const config = valueOf(parseWith([ACCOUNT_ID_0, id]));
      expect(config.accounts[0]?.actual).toEqual({ account_id: id, start_date: A.start_date });
    });
  }
});

describe("AS3: mapping rejected, each a single change giving invalid-schema at the stated path", () => {
  const cases: [name: string, edit: Edit, path: string][] = [
    ["accounts[0].actual null", ["accounts[0].actual", null], "accounts[0].actual"],
    ["accounts[0].actual []", ["accounts[0].actual", []], "accounts[0].actual"],
    ['accounts[0].actual "x"', ["accounts[0].actual", "x"], "accounts[0].actual"],
    ["accounts[0].actual 1", ["accounts[0].actual", 1], "accounts[0].actual"],
    ["accounts[0].actual {} (account_id)", ["accounts[0].actual", {}], ACCOUNT_ID_0],
    ["accounts[0].actual {} (start_date)", ["accounts[0].actual", {}], START_DATE_0],
    ["an extra key note", ["accounts[0].actual.note", "synthetic"], "accounts[0].actual.note"],
    ['account_id ""', [ACCOUNT_ID_0, ""], ACCOUNT_ID_0],
    ["account_id null", [ACCOUNT_ID_0, null], ACCOUNT_ID_0],
    ["account_id 1", [ACCOUNT_ID_0, 1], ACCOUNT_ID_0],
    ["account_id removed", [ACCOUNT_ID_0, undefined], ACCOUNT_ID_0],
    ['start_date "2026-02-30"', [START_DATE_0, "2026-02-30"], START_DATE_0],
    ['start_date "2026-3-1"', [START_DATE_0, "2026-3-1"], START_DATE_0],
    ['start_date ""', [START_DATE_0, ""], START_DATE_0],
    ["start_date null", [START_DATE_0, null], START_DATE_0],
    ["start_date 20260301", [START_DATE_0, 20260301], START_DATE_0],
    ["start_date removed", [START_DATE_0, undefined], START_DATE_0],
  ];
  for (const [name, edit, path] of cases) {
    it(`${name} is rejected at ${path}`, () => {
      expectIssueAt(parseWith(edit), "invalid-schema", path);
    });
  }
});

describe("AS4: each Actual account once", () => {
  it("A also on accounts[1] gives exactly one issue, at accounts[1].actual.account_id", () => {
    expectSingleIssueAt(parseWith(["accounts[1].actual", { ...A }]), ACCOUNT_ID_1);
  });

  it("A on all three accounts gives exactly two issues, at accounts[1] and accounts[2], none at accounts[0]", () => {
    const result = parseWithThirdAccount(
      ["accounts[1].actual", { ...A }],
      ["accounts[2].actual", { ...A }],
    );
    const issues = issuesOf(result);
    expect(issues.map(({ kind, path }) => ({ kind, path }))).toEqual([
      { kind: "invalid-schema", path: ACCOUNT_ID_1 },
      { kind: "invalid-schema", path: ACCOUNT_ID_2 },
    ]);
    expect(issues.some((i) => i.path.startsWith("accounts[0]"))).toBe(false);
  });

  const distinctPairs: [string, string, string][] = [
    ['"a" and "A" (case is not folded)', "a", "A"],
    ['"a" and "a " (no trimming)', "a", "a "],
  ];
  for (const [name, first, second] of distinctPairs) {
    it(`ids ${name} on accounts[0] and accounts[1] load`, () => {
      const config = valueOf(
        parseWith(
          [ACCOUNT_ID_0, first],
          ["accounts[1].actual", { account_id: second, start_date: A.start_date }],
        ),
      );
      expect(config.accounts[0]?.actual?.account_id).toBe(first);
      expect(config.accounts[1]?.actual?.account_id).toBe(second);
    });
  }

  it("two accounts with different ids and the same start_date load", () => {
    const other = { account_id: "synthetic-actual-account-2", start_date: A.start_date };
    const config = valueOf(parseWith(["accounts[1].actual", other]));
    expect(config.accounts[0]?.actual).toEqual(A);
    expect(config.accounts[1]?.actual).toEqual(other);
  });

  it('"" on accounts[0] and on accounts[1] gives one issue at each account_id path and none for the repeat', () => {
    const result = parseWith(
      [ACCOUNT_ID_0, ""],
      ["accounts[1].actual", { account_id: "", start_date: A.start_date }],
    );
    const paths = pathsOf(result);
    expect(paths.filter((p) => p === ACCOUNT_ID_0)).toHaveLength(1);
    expect(paths.filter((p) => p === ACCOUNT_ID_1)).toHaveLength(1);
    expect(paths).toHaveLength(2);
  });
});

describe("AS5: actual.max_deletes_per_account", () => {
  for (const value of [0, 1, 9007199254740991]) {
    it(`accepts ${String(value)}, returned unchanged`, () => {
      expect(actualOf(parseWith([MAX_DELETES, value])).max_deletes_per_account).toBe(value);
    });
  }

  it("the fixture's 10 is returned", () => {
    expect(actualOf(parseWith()).max_deletes_per_account).toBe(10);
  });

  const rejected: [string, Json | undefined][] = [
    ["-1", -1],
    ["1.5", 1.5],
    ['"10"', "10"],
    ["null", null],
    ["true", true],
    ["9007199254740992", 9007199254740992],
    ["removed", undefined],
  ];
  for (const [name, value] of rejected) {
    it(`rejects ${name} at ${MAX_DELETES}`, () => {
      expectIssueAt(parseWith([MAX_DELETES, value]), "invalid-schema", MAX_DELETES);
    });
  }
});

describe("AS6: actual.step_timeout_ms", () => {
  for (const value of [1, 60000, 2147483647]) {
    it(`accepts ${String(value)}, returned unchanged`, () => {
      expect(actualOf(parseWith([STEP_TIMEOUT, value])).step_timeout_ms).toBe(value);
    });
  }

  const rejected: [string, Json | undefined][] = [
    ["0", 0],
    ["-1", -1],
    ["1.5", 1.5],
    ['"60000"', "60000"],
    ["null", null],
    ["2147483648", 2147483648],
    ["removed", undefined],
  ];
  for (const [name, value] of rejected) {
    it(`rejects ${name} at ${STEP_TIMEOUT}`, () => {
      expectIssueAt(parseWith([STEP_TIMEOUT, value]), "invalid-schema", STEP_TIMEOUT);
    });
  }
});

describe("AS7: actual.work_dir accepted values are returned exactly", () => {
  const accepted = [
    "/run/example-app/actual",
    "/",
    "/a/./b",
    "/a//b/",
    "/a..b/c",
    "/a/.../b",
    "/a/b..",
    "/data/ø",
  ];
  for (const value of accepted) {
    it(`accepts ${JSON.stringify(value)}`, () => {
      expect(actualOf(parseWith([WORK_DIR, value])).work_dir).toBe(value);
    });
  }
});

describe("AS8: actual.work_dir rejected values give exactly one issue, at actual.work_dir", () => {
  const rejected: [string, Json | undefined][] = [
    ['""', ""],
    ['"run/x"', "run/x"],
    ['"./x"', "./x"],
    ['"/a/../b"', "/a/../b"],
    ['"/a/.."', "/a/.."],
    ['"/.."', "/.."],
    ['"/a/*"', "/a/*"],
    ['"/a*b"', "/a*b"],
    ['"/a b"', "/a b"],
    ['" /a"', " /a"],
    ['"/a\\t"', "/a\t"],
    ['"/a\\n"', "/a\n"],
    ['"/a\\u0000"', "/a\u0000"],
    ['"/a\\u007f"', "/a\u007f"],
    ['"/a\\u0085"', "/a\u0085"],
    ['"/a\\u00a0"', "/a\u00a0"],
    ['"/a\\u2028"', "/a\u2028"],
    ['"/a/../b c*" (several rules broken)', "/a/../b c*"],
    ["null", null],
    ["1", 1],
    ['["/a"]', ["/a"]],
    ["removed", undefined],
  ];
  for (const [name, value] of rejected) {
    it(`rejects ${name}`, () => {
      expectSingleIssueAt(parseWith([WORK_DIR, value]), WORK_DIR);
    });
  }
});

describe("AS9: actual.encryption_password_ref", () => {
  it("without it the returned actual has no such key", () => {
    expect("encryption_password_ref" in actualOf(parseWith())).toBe(false);
  });

  it('"secret:actual-encryption-password" is returned unchanged', () => {
    const value = "secret:actual-encryption-password";
    expect(actualOf(parseWith([PASSWORD_REF, value])).encryption_password_ref).toBe(value);
  });

  it("the same value as api_key_ref loads", () => {
    const apiKeyRef = (validConfig().actual as JsonObject).api_key_ref as string;
    const actual = actualOf(parseWith([PASSWORD_REF, apiKeyRef]));
    expect(actual.encryption_password_ref).toBe(apiKeyRef);
    expect(actual.api_key_ref).toBe(apiKeyRef);
  });

  const rejected: [string, Json][] = [
    ['""', ""],
    ['"plain-password"', "plain-password"],
    ['"secret:Upper"', "secret:Upper"],
    ["null", null],
    ["1", 1],
  ];
  for (const [name, value] of rejected) {
    it(`rejects ${name} at ${PASSWORD_REF}`, () => {
      expectIssueAt(parseWith([PASSWORD_REF, value]), "invalid-schema", PASSWORD_REF);
    });
  }
});

describe("AS10: together and without values", () => {
  it("six problems in one config give at least those six issues, at their paths", () => {
    const result = parseWith(
      [START_DATE_0, "2026-02-30"],
      ["accounts[1].actual", { account_id: A.account_id, start_date: "2026-04-01" }],
      [MAX_DELETES, -1],
      [STEP_TIMEOUT, 0],
      [WORK_DIR, "x"],
      [PASSWORD_REF, "x"],
    );
    for (const path of [
      START_DATE_0,
      ACCOUNT_ID_1,
      MAX_DELETES,
      STEP_TIMEOUT,
      WORK_DIR,
      PASSWORD_REF,
    ]) {
      expectIssueAt(result, "invalid-schema", path);
    }
  });

  it("no issue message and no formatConfigIssues line contains a value from the new fields", () => {
    const accountId = "zz-distinct-actual-id-zz";
    const startDate = "zz-distinct-date-zz";
    const workDir = "/zz-distinct-dir-zz/*";
    const passwordRef = "zz-distinct-pass-zz";
    const result = parseWith(
      ["accounts[0].actual", { account_id: accountId, start_date: startDate }],
      ["accounts[1].actual", { account_id: accountId, start_date: A.start_date }],
      [WORK_DIR, workDir],
      [PASSWORD_REF, passwordRef],
      [MAX_DELETES, 987654.5],
      [STEP_TIMEOUT, 987653.5],
    );
    // Control: every new field is reported, so its message is really checked below.
    for (const path of [
      START_DATE_0,
      ACCOUNT_ID_1,
      MAX_DELETES,
      STEP_TIMEOUT,
      WORK_DIR,
      PASSWORD_REF,
    ]) {
      expectIssueAt(result, "invalid-schema", path);
    }
    const issues = issuesOf(result);
    const lines = formatConfigIssues({ issues }).split("\n");
    expect(lines).toHaveLength(issues.length);
    const values = [
      accountId,
      "distinct-actual-id",
      startDate,
      "distinct-date",
      "zz-distinct-dir-zz",
      passwordRef,
      "distinct-pass",
      "987654",
      "987653",
    ];
    for (const value of values) {
      for (const issue of issues)
        expect(issue.message, `message at ${issue.path}`).not.toContain(value);
      for (const line of lines) expect(line).not.toContain(value);
    }
  });
});
