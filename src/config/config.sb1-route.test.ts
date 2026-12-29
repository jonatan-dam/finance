// T154 config: the settings of the SB1 route, `adapters.sb1` and `banks[].bank_key` (src/config/SPEC.md
// § Acceptance criteria › SB1 route options, SO2–SO11; SO1 is about two approved test files, and SO12 is in
// config.sb1-route-types.test.ts and config.sb1-route.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json: `banks[0]` has the adapter `sb1`, `banks[1]` has the
// adapter `enable-banking`, no bank has `bank_key`, and `adapters` has only `enable_banking`. Every value is
// synthetic.
//
// A rejection test first checks that the same field loads with a valid value. Without that control, a
// schema that does not know the key at all would also give one issue at the expected path.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  getAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SB1 = "adapters.sb1";
const EB = "adapters.enable_banking";
const KEY = "banks[0].bank_key";
const EB_KEY = "banks[1].bank_key";

/** The section `S` of the acceptance criteria. */
const S = {
  redirect_url: "https://app.example/consent/callback",
  max_retries: 2,
  retry_backoff_ms: 1000,
  max_pages: 50,
  request_timeout_ms: 10000,
} as const satisfies JsonObject;
const FIELDS = [
  "redirect_url",
  "max_retries",
  "retry_backoff_ms",
  "max_pages",
  "request_timeout_ms",
] as const;

type Edit = readonly [path: string, value: Json | undefined];

/** Parses the fixture with each [path, value] set, in order; `undefined` deletes the key. */
function parseWith(...edits: Edit[]): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of edits) {
    if (value === undefined) deleteAt(c, path);
    else setAt(c, path, structuredClone(value));
  }
  return parseConfig(c, FILE);
}

/** Changes `banks[0]` to a valid `enable-banking` bank, so that no bank has the adapter `sb1`. */
const FIRST_BANK_TO_EB: Edit[] = [
  ["banks[0].adapter", "enable-banking"],
  ["banks[0].profile", "profile-b"],
  ["banks[0].aspsp", { name: "Example Bank A", country: "NO" }],
];
/** Changes `banks[1]` to an `sb1` bank without `aspsp`, so that no bank has the adapter `enable-banking`. */
const SECOND_BANK_TO_SB1: Edit[] = [
  ["banks[1].adapter", "sb1"],
  ["banks[1].aspsp", undefined],
];

type Found = { readonly kind: string; readonly path: string };
const byPath = (a: Found, b: Found) => a.path.localeCompare(b.path);

/** Exactly one `invalid-schema` issue at each of `paths`, and no other issue. */
function expectIssuesAt(result: ConfigResult<InstanceConfig>, ...paths: string[]): void {
  const found = issuesOf(result).map(({ kind, path }) => ({ kind, path }));
  const expected = paths.map((path) => ({ kind: "invalid-schema", path }));
  expect(found.sort(byPath)).toEqual(expected.sort(byPath));
}

/** The control of the rejection tests: the fixture loads with `S` and with a `bank_key` on `banks[0]`. */
function expectNewFieldsLoad(): void {
  const config = valueOf(parseWith([SB1, S], [KEY, "bank-x"]));
  expect(config.adapters.sb1).toEqual(S);
  expect(config.banks[0]?.bank_key).toBe("bank-x");
}

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
function expectRejectedAt(result: ConfigResult<InstanceConfig>, path: string): void {
  expectNewFieldsLoad();
  expectIssuesAt(result, path);
}

/** `config` with `bank_key` on `banks[0]`, and nothing else changed. */
const withKeyOnFirst = (config: InstanceConfig, bank_key: string): InstanceConfig => ({
  ...config,
  banks: config.banks.map((bank, i) => (i === 0 ? { ...bank, bank_key } : bank)),
});

describe("SO2: config/example.json shows the new fields and loads with them", () => {
  const sb1BanksOf = (raw: JsonObject) =>
    (raw.banks as JsonObject[]).filter((bank) => bank.adapter === "sb1");

  it('the example has adapters.sb1 equal to S, and bank_key "bank-x" on its one bank with the adapter sb1', () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect((raw.adapters as JsonObject).sb1).toEqual(S);
    expect(sb1BanksOf(raw).map((bank) => bank.bank_key)).toEqual(["bank-x"]);
  });

  it("the example loads with ok: true, and the returned values are the same", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(config.adapters.sb1).toEqual(S);
    const sb1Banks = config.banks.filter((bank) => bank.adapter === "sb1");
    expect(sb1Banks.map((bank) => bank.bank_key)).toEqual(["bank-x"]);
  });
});

describe("SO3: both parts are optional, and nothing is filled in", () => {
  it("the fixture loads; the returned adapters has no sb1 key, and no returned bank has a bank_key key", () => {
    const config = valueOf(parseWith());
    expect("sb1" in config.adapters).toBe(false);
    expect(config.banks.map((bank) => "bank_key" in bank)).toEqual([false, false]);
  });

  it("with only S, the section is returned as given, and the rest is the same as without it", () => {
    const without = valueOf(parseWith());
    expect(valueOf(parseWith([SB1, S]))).toStrictEqual({
      ...without,
      adapters: { ...without.adapters, sb1: S },
    });
  });

  it('with only bank_key "bank-x" on banks[0], the key is returned as given, and the rest is the same as without it', () => {
    const without = valueOf(parseWith());
    expect(valueOf(parseWith([KEY, "bank-x"]))).toStrictEqual(withKeyOnFirst(without, "bank-x"));
  });

  it("with both, each is returned as given, and the rest is the same as without them", () => {
    const without = valueOf(parseWith());
    expect(valueOf(parseWith([SB1, S], [KEY, "bank-x"]))).toStrictEqual({
      ...withKeyOnFirst(without, "bank-x"),
      adapters: { ...without.adapters, sb1: S },
    });
  });
});

describe("SO4: the sections of the two routes", () => {
  it("with both sections and different values in them, each section is returned with its own values", () => {
    const other = {
      redirect_url: "https://app.example/other",
      max_retries: 3,
      retry_backoff_ms: 1500,
      max_pages: 40,
      request_timeout_ms: 20000,
    };
    const { adapters } = valueOf(parseWith([SB1, other]));
    expect(adapters).toStrictEqual({ enable_banking: getAt(validConfig(), EB), sb1: other });
  });

  it("S loads when no bank has the adapter sb1", () => {
    const config = valueOf(parseWith(...FIRST_BANK_TO_EB, [SB1, S]));
    expect(config.banks.map((bank) => bank.adapter)).toEqual(["enable-banking", "enable-banking"]);
    expect(config.adapters.sb1).toEqual(S);
  });

  it("when no bank has the adapter sb1, S with max_pages 0 is rejected at adapters.sb1.max_pages", () => {
    expectRejectedAt(
      parseWith(...FIRST_BANK_TO_EB, [SB1, { ...S, max_pages: 0 }]),
      `${SB1}.max_pages`,
    );
  });

  it('when both banks have the adapter sb1, adapters {"sb1": S} loads and is returned without an enable_banking key', () => {
    const config = valueOf(parseWith(...SECOND_BANK_TO_SB1, ["adapters", { sb1: S }]));
    expect(config.adapters).toStrictEqual({ sb1: S });
    expect("enable_banking" in config.adapters).toBe(false);
  });

  it('with the banks of the fixture, adapters {"sb1": S} is rejected at adapters.enable_banking', () => {
    expectRejectedAt(parseWith(["adapters", { sb1: S }]), EB);
  });
});

describe("SO5: keys", () => {
  for (const field of FIELDS) {
    it(`S without ${field} is rejected at ${SB1}.${field}`, () => {
      expectRejectedAt(parseWith([SB1, S], [`${SB1}.${field}`, undefined]), `${SB1}.${field}`);
    });
  }

  it("adapters.sb1 as {} gives exactly five issues, one at each field", () => {
    expectNewFieldsLoad();
    expectIssuesAt(parseWith([SB1, {}]), ...FIELDS.map((field) => `${SB1}.${field}`));
  });

  for (const key of ["extra", "_comment"]) {
    it(`the extra key ${key} in S is rejected at ${SB1}.${key}`, () => {
      expectRejectedAt(parseWith([SB1, { ...S, [key]: "x" }]), `${SB1}.${key}`);
    });
  }

  it("S with max_retry in place of max_retries gives exactly two issues, one at each of the two keys", () => {
    expectNewFieldsLoad();
    expectIssuesAt(
      parseWith([SB1, S], [`${SB1}.max_retries`, undefined], [`${SB1}.max_retry`, 2]),
      `${SB1}.max_retry`,
      `${SB1}.max_retries`,
    );
  });

  for (const value of [1, "x", true, null, []] satisfies Json[]) {
    it(`adapters.sb1 as ${JSON.stringify(value)} is rejected at ${SB1}`, () => {
      expectRejectedAt(parseWith([SB1, value]), SB1);
    });
  }

  it("S under the misspelled key adapters.sb2 is rejected at adapters.sb2", () => {
    expectRejectedAt(parseWith(["adapters.sb2", S]), "adapters.sb2");
  });

  it('the misspelled key bank_keys "bank-x" on banks[0] is rejected at banks[0].bank_keys', () => {
    expectRejectedAt(parseWith(["banks[0].bank_keys", "bank-x"]), "banks[0].bank_keys");
  });
});

describe("SO6: the four integers", () => {
  const integers = [
    { field: "max_retries", accepted: [0, 1, 10], outside: [11] },
    { field: "retry_backoff_ms", accepted: [0, 1, 60000], outside: [60001] },
    { field: "max_pages", accepted: [1, 2, 1000], outside: [0, 1001] },
    { field: "request_timeout_ms", accepted: [1, 2, 600000], outside: [0, 600001] },
  ] as const;
  const neverAccepted: Json[] = [-1, 2.5, 9007199254740992, "5", "", null, true, [5], {}];

  for (const { field, accepted, outside } of integers) {
    for (const value of accepted) {
      it(`${field} accepts ${String(value)}, and the section is returned unchanged`, () => {
        const section = { ...S, [field]: value };
        expect(valueOf(parseWith([SB1, section])).adapters.sb1).toStrictEqual(section);
      });
    }
    for (const value of [...outside, ...neverAccepted]) {
      it(`${field} rejects ${JSON.stringify(value)} at ${SB1}.${field}`, () => {
        expectRejectedAt(parseWith([SB1, { ...S, [field]: value }]), `${SB1}.${field}`);
      });
    }
  }
});

describe("SO7: redirect_url accepts these values and returns them exactly as written", () => {
  for (const url of [
    "https://app.example",
    "https://app.example:8443/cb",
    "https://App.Example/cb",
    "https://app.example/cb?x=1",
    "https://app.example/cb?",
    "https://app.example/cb?u=a%40b",
    "http://localhost",
    "http://localhost:8080/cb",
    "https://app.example/cb?state=1",
  ]) {
    it(`accepts ${JSON.stringify(url)}`, () => {
      const config = valueOf(parseWith([SB1, { ...S, redirect_url: url }]));
      expect(config.adapters.sb1?.redirect_url).toBe(url);
    });
  }
});

describe("SO8: redirect_url rejects these values, with the message of adapters.enable_banking.redirect_url", () => {
  for (const value of [
    "http://app.example/cb",
    "http://127.0.0.1:8080/cb",
    "/consent/callback",
    "",
    "ftp://app.example/cb",
    "HTTPS://app.example/cb",
    "https:app.example/cb",
    " https://app.example/cb",
    "https://app.example/cb\n",
    "https://app.example/cb#top",
    "https://user:pw@app.example/cb",
    "https://app.example/cb?u=a@b",
    "https://app.example\\cb",
    "https://app.example:0/cb",
    "https://app.example:0443/cb",
    "https://app.example:65536/cb",
    "https://%61pp.example/cb",
    "https://nøkkel.example/cb",
    42,
    null,
    true,
    [],
    {},
  ] satisfies Json[]) {
    it(`rejects ${JSON.stringify(value)} at ${SB1}.redirect_url, with the same message as the other route`, () => {
      const result = parseWith([SB1, { ...S, redirect_url: value }]);
      expectRejectedAt(result, `${SB1}.redirect_url`);
      const other = parseWith([SB1, S], [`${EB}.redirect_url`, value]);
      expectIssuesAt(other, `${EB}.redirect_url`);
      const messages = (r: ConfigResult<InstanceConfig>) => issuesOf(r).map((i) => i.message);
      expect(messages(result)).toEqual(messages(other));
    });
  }
});

describe("SO9: the form of bank_key on an sb1 bank", () => {
  for (const key of ["bank-x", "A", "0", ".", "a.b_C-9", "a".repeat(64)]) {
    it(`accepts ${JSON.stringify(key)} (length ${String(key.length)}) and returns it unchanged`, () => {
      expect(valueOf(parseWith([KEY, key])).banks[0]?.bank_key).toBe(key);
    });
  }

  for (const value of [
    "",
    "a".repeat(65),
    "bank x",
    " bank-x",
    "bank-x\n",
    "bank/x",
    "bank&x=1",
    "bank%2Dx",
    "bånk",
    1,
    null,
    true,
    [],
    {},
  ] satisfies Json[]) {
    const length = typeof value === "string" ? ` (length ${String(value.length)})` : "";
    it(`rejects ${JSON.stringify(value)}${length} at ${KEY}`, () => {
      expectRejectedAt(parseWith([KEY, value]), KEY);
    });
  }

  it('the same bank_key "bank-x" on two sb1 banks loads', () => {
    const config = valueOf(parseWith(...SECOND_BANK_TO_SB1, [KEY, "bank-x"], [EB_KEY, "bank-x"]));
    expect(config.banks.map((bank) => bank.bank_key)).toEqual(["bank-x", "bank-x"]);
  });
});

describe("SO10: bank_key on a bank with another adapter", () => {
  it(`"bank-x" on the enable-banking bank is rejected at ${EB_KEY}, without adapters.sb1`, () => {
    expectRejectedAt(parseWith([EB_KEY, "bank-x"]), EB_KEY);
  });

  it(`"bank-x" on the enable-banking bank is rejected at ${EB_KEY}, with adapters.sb1 equal to S`, () => {
    expectRejectedAt(parseWith([SB1, S], [EB_KEY, "bank-x"]), EB_KEY);
  });

  it(`"bank x" on the enable-banking bank gives exactly two issues, both at ${EB_KEY}`, () => {
    expectNewFieldsLoad();
    expectIssuesAt(parseWith([EB_KEY, "bank x"]), EB_KEY, EB_KEY);
  });

  it('bank_key "bank-x" with the adapter "other" on banks[0] is rejected at banks[0].adapter only', () => {
    expectRejectedAt(parseWith([KEY, "bank-x"], ["banks[0].adapter", "other"]), "banks[0].adapter");
  });
});

describe("SO11: all problems are reported together, and no message contains a value", () => {
  const URL_USER = "zz-distinct-user-zz";
  const PAGES = 987654.5;
  const BAD_KEY = "zz distinct key zz";
  const OTHER_KEY = "zz-distinct-other-zz";
  const PATHS = ["version", `${SB1}.redirect_url`, `${SB1}.max_pages`, KEY, EB_KEY];
  const parseBad = () =>
    parseWith(
      ["version", 2],
      [SB1, { ...S, redirect_url: `https://${URL_USER}@app.example/cb`, max_pages: PAGES }],
      [KEY, BAD_KEY],
      [EB_KEY, OTHER_KEY],
    );

  it("the five problems give exactly five issues, one at each path", () => {
    expectNewFieldsLoad();
    expectIssuesAt(parseBad(), ...PATHS);
  });

  it("no issue message and no formatConfigIssues line contains one of the four values", () => {
    const issues = issuesOf(parseBad());
    // Every value must have reached its own rule; otherwise this test would show nothing.
    expect(issues.map(({ path }) => path)).toEqual(expect.arrayContaining(PATHS));
    const texts = [
      ...issues.map(({ message }) => message),
      ...formatConfigIssues({ issues }).split("\n"),
    ];
    for (const text of texts) {
      for (const value of [URL_USER, String(PAGES), BAD_KEY, OTHER_KEY]) {
        expect(text).not.toContain(value);
      }
    }
  });
});
