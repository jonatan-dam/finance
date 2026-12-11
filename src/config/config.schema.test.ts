// T002 config: validation rules of parseConfig on a synthetic valid config with one change at a time
// (src/config/SPEC.md § Instance config › Validation rules, Acceptance criteria 4–18, Synthetic examples).
import { describe, expect, it } from "vitest";
import { parsePercent, ZERO } from "../core/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectIssueAt,
  expectIssueWithin,
  issuesOf,
  VALID_CONFIG_FILE,
  validConfig,
  valueOf,
} from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  getAt,
  type Json,
  type JsonObject,
  reachable,
  setAt,
} from "../../tests/helpers/json.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

/** parseConfig on the valid fixture after `edit`. */
function parseEdited(edit: (c: JsonObject) => void) {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

/** parseConfig on the valid fixture with `path` set to `value`. */
function parseWith(path: string, value: Json) {
  return parseEdited((c) => setAt(c, path, value));
}

function percent(s: string) {
  const r = parsePercent(s);
  if (!r.ok) throw new Error(`test bug: parsePercent("${s}") failed`);
  return r.value;
}

/** Switches the fixture's tax card to the percent method with a valid withholding_percent. */
function percentMethod(c: JsonObject): void {
  setAt(c, "tax.withholding", "percent");
  deleteAt(c, "tax.table_number");
  setAt(c, "tax.withholding_percent", "30");
}

describe("baseline: the synthetic valid config", () => {
  it("is accepted (SPEC synthetic example: no change → ok: true)", () => {
    expect(parseConfig(validConfig(), FILE).ok).toBe(true);
  });

  it("issues carry the file name passed to parseConfig", () => {
    const issues = issuesOf(parseWith("version", 2));
    for (const issue of issues) expect(issue.file).toBe(FILE);
  });

  it(`the fixture ${VALID_CONFIG_FILE} keeps the SPEC's loan example as loans[0]`, () => {
    expect(getAt(validConfig(), "loans[0].id")).toBe("loan-x");
  });
});

describe("AC4: several independent problems are all returned in one error", () => {
  it('"version": 2 and accounts[0].bank: "bank-z" → two issues, both reported', () => {
    const result = parseEdited((c) => {
      setAt(c, "version", 2);
      setAt(c, "accounts[0].bank", "bank-z");
    });
    expectIssueAt(result, "invalid-schema", "version");
    expectIssueAt(result, "invalid-reference", "accounts[0].bank");
  });

  it("three broken fields → at least three issues, each with the right path", () => {
    const result = parseEdited((c) => {
      setAt(c, "loans[0].monthly_payment_ore", 2500.5);
      setAt(c, "sync.timezone", "Mars/Base_One");
      setAt(c, "banks[1].credentials_ref", "abc123token");
    });
    expect(issuesOf(result).length).toBeGreaterThanOrEqual(3);
    expectIssueAt(result, "invalid-schema", "loans[0].monthly_payment_ore");
    expectIssueAt(result, "invalid-schema", "sync.timezone");
    expectIssueAt(result, "invalid-schema", "banks[1].credentials_ref");
  });

  it("problems in different sections and list items are all reported", () => {
    const result = parseEdited((c) => {
      setAt(c, "accounts[1].kind", "piggy_bank");
      setAt(c, "loans[1].payment_day", 32);
      setAt(c, "alerts.tax_card_gap_ore", -1);
      setAt(c, "actual.server_url", "/relative/path");
    });
    expectIssueAt(result, "invalid-schema", "accounts[1].kind");
    expectIssueAt(result, "invalid-schema", "loans[1].payment_day");
    expectIssueAt(result, "invalid-schema", "alerts.tax_card_gap_ore");
    expectIssueAt(result, "invalid-schema", "actual.server_url");
  });

  it("a schema problem and a cross-reference problem in the same item are both reported", () => {
    const result = parseEdited((c) => {
      setAt(c, "accounts[0].nickname", "");
      setAt(c, "accounts[0].bank", "bank-z");
    });
    expectIssueAt(result, "invalid-schema", "accounts[0].nickname");
    expectIssueAt(result, "invalid-reference", "accounts[0].bank");
  });
});

describe("AC5: unknown keys are rejected at every level; _comment and _synthetic only at the top", () => {
  const unknownKeyPaths = [
    "accounts[1].colour", // SPEC synthetic example
    "extra",
    "banks[0].extra",
    "profiles.profile-b.extra",
    "loans[0].extra",
    "loans[0].rate.extra",
    "loans[1].rate.extra",
    "loans[0].detection.extra",
    "tax.extra",
    "sync.extra",
    "hosting.extra",
    "alerts.extra",
    "actual.extra",
    "store.extra",
  ];
  for (const path of unknownKeyPaths) {
    it(`an extra key ${path} → invalid-schema at ${path}`, () => {
      expectIssueAt(parseWith(path, "synthetic"), "invalid-schema", path);
    });
  }

  it("top-level _comment and _synthetic are accepted", () => {
    const c = validConfig();
    expect(c._comment).toBeTypeOf("string");
    expect(c._synthetic).toBe(true);
    expect(parseConfig(c, FILE).ok).toBe(true);
  });

  it("a config without _comment and _synthetic is accepted too", () => {
    const result = parseEdited((c) => {
      deleteAt(c, "_comment");
      deleteAt(c, "_synthetic");
    });
    expect(result.ok).toBe(true);
  });

  for (const path of [
    "accounts[0]._comment",
    "loans[0]._synthetic",
    "tax._comment",
    "profiles.profile-b._comment",
  ]) {
    it(`${path} below the top level → invalid-schema at ${path}`, () => {
      const value = path.endsWith("_synthetic") ? true : "synthetic";
      expectIssueAt(parseWith(path, value), "invalid-schema", path);
    });
  }

  it("another _ key at the top level (_note) is rejected", () => {
    expectIssueAt(parseWith("_note", "synthetic"), "invalid-schema", "_note");
  });

  it("top-level _synthetic other than true is rejected", () => {
    expectIssueAt(parseWith("_synthetic", false), "invalid-schema", "_synthetic");
  });

  it("top-level _comment that is not a string is rejected", () => {
    expectIssueAt(parseWith("_comment", 1), "invalid-schema", "_comment");
  });
});

describe("AC6: version other than 1 is rejected", () => {
  for (const v of [2, 0, -1, 1.5, "1", null, true] as Json[]) {
    it(`version ${JSON.stringify(v)} → invalid-schema at version`, () => {
      expectIssueAt(parseWith("version", v), "invalid-schema", "version");
    });
  }

  it("a missing version is rejected", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "version")),
      "invalid-schema",
      "version",
    );
  });
});

describe("AC7: money fields", () => {
  const moneyFields = [
    "loans[0].principal_ore",
    "loans[1].monthly_payment_ore",
    "loans[1].fees_per_payment_ore",
    "tax.expected_interest_ore",
    "alerts.balance_mismatch_tolerance_ore",
    "alerts.tax_card_gap_ore",
  ];
  const badMoney: [string, Json][] = [
    ["a fraction", 2500.5],
    ["a string", "2500"],
    ["a negative number", -100],
    ["an unsafe integer", 2 ** 53],
    ["a huge number", 1e300],
    ["a boolean", true],
  ];
  for (const path of moneyFields) {
    for (const [what, value] of badMoney) {
      it(`${path} given as ${what} → invalid-schema at ${path}`, () => {
        expectIssueAt(parseWith(path, value), "invalid-schema", path);
      });
    }
  }

  it("SPEC example: loans[0].monthly_payment_ore: 2500.5 → invalid-schema at loans[0].monthly_payment_ore", () => {
    expectIssueAt(
      parseWith("loans[0].monthly_payment_ore", 2500.5),
      "invalid-schema",
      "loans[0].monthly_payment_ore",
    );
  });

  it("principal_ore: 0 is rejected", () => {
    expectIssueAt(
      parseWith("loans[0].principal_ore", 0),
      "invalid-schema",
      "loans[0].principal_ore",
    );
  });

  it("monthly_payment_ore: 0 is rejected", () => {
    expectIssueAt(
      parseWith("loans[1].monthly_payment_ore", 0),
      "invalid-schema",
      "loans[1].monthly_payment_ore",
    );
  });

  it("zero is accepted for the other money fields", () => {
    const config = valueOf(
      parseEdited((c) => {
        setAt(c, "loans[1].fees_per_payment_ore", 0);
        setAt(c, "tax.expected_interest_ore", 0);
        setAt(c, "alerts.balance_mismatch_tolerance_ore", 0);
        setAt(c, "alerts.tax_card_gap_ore", 0);
      }),
    );
    expect(config.alerts.tax_card_gap_ore).toBe(0);
    expect(config.tax.expected_interest_ore).toBe(0);
  });

  it("the largest safe integer is accepted as money and returned unchanged", () => {
    const config = valueOf(parseWith("loans[0].principal_ore", Number.MAX_SAFE_INTEGER));
    expect(config.loans[0]?.principal_ore).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("expected_interest_ore may be null or an integer", () => {
    expect(
      valueOf(parseWith("tax.expected_interest_ore", null)).tax.expected_interest_ore,
    ).toBeNull();
    expect(valueOf(parseWith("tax.expected_interest_ore", 1500000)).tax.expected_interest_ore).toBe(
      1500000,
    );
  });
});

describe("AC8: rate fields", () => {
  const badRates: [string, Json][] = [
    ["a JSON number", 5.25],
    ["an empty string", ""],
    ["a negative", "-1.5"],
    ["a comma decimal", "5,25"],
    ["an exponent", "5e2"],
    ["letters", "abc"],
    ["a percent sign", "5.25%"],
    ["null", null],
  ];
  const rateFields: [string, (c: JsonObject) => void][] = [
    ["loans[0].rate.value", () => undefined],
    ["tax.holiday_pay_rate", () => undefined],
    ["tax.withholding_percent", percentMethod],
  ];
  for (const [path, setup] of rateFields) {
    for (const [what, value] of badRates) {
      it(`${path} given as ${what} → invalid-schema at ${path}`, () => {
        const result = parseEdited((c) => {
          setup(c);
          setAt(c, path, value);
        });
        expectIssueAt(result, "invalid-schema", path);
      });
    }
  }

  it("SPEC example: loans[0].rate.value: 5.25 (number) → invalid-schema at loans[0].rate.value", () => {
    expectIssueAt(parseWith("loans[0].rate.value", 5.25), "invalid-schema", "loans[0].rate.value");
  });

  it('"5.25" parses to the same Rate as core parsePercent("5.25")', () => {
    const config = valueOf(parseWith("loans[0].rate.value", "5.25"));
    const rate = config.loans[0]?.rate;
    expect(rate?.source).toBe("config");
    expect(rate?.source === "config" ? rate.value : undefined).toEqual(percent("5.25"));
  });

  it("tax.holiday_pay_rate and tax.withholding_percent parse with parsePercent", () => {
    const config = valueOf(
      parseEdited((c) => {
        percentMethod(c);
        setAt(c, "tax.withholding_percent", "33.5");
        setAt(c, "tax.holiday_pay_rate", "12");
      }),
    );
    expect(config.tax.withholding_percent).toEqual(percent("33.5"));
    expect(config.tax.holiday_pay_rate).toEqual(percent("12"));
  });

  it('a zero rate "0" is accepted', () => {
    const config = valueOf(parseWith("loans[0].rate.value", "0"));
    const rate = config.loans[0]?.rate;
    expect(rate?.source === "config" ? rate.value : undefined).toEqual(percent("0"));
  });

  it("rate.source config without value, and fact without fact_prefix, are rejected", () => {
    expectIssueWithin(
      parseEdited((c) => deleteAt(c, "loans[0].rate.value")),
      "invalid-schema",
      "loans[0].rate",
    );
    expectIssueWithin(
      parseEdited((c) => deleteAt(c, "loans[1].rate.fact_prefix")),
      "invalid-schema",
      "loans[1].rate",
    );
  });

  it("rate.source other than fact or config is rejected", () => {
    expectIssueWithin(parseWith("loans[0].rate.source", "bank"), "invalid-schema", "loans[0].rate");
  });

  for (const prefix of [
    "Example.Rate",
    "example..rate",
    "example.",
    "1example",
    "example rate",
    "",
  ]) {
    it(`rate.fact_prefix ${JSON.stringify(prefix)} (not the fact-id pattern) is rejected`, () => {
      expectIssueAt(
        parseWith("loans[1].rate.fact_prefix", prefix),
        "invalid-schema",
        "loans[1].rate.fact_prefix",
      );
    });
  }

  it("a fact_prefix that matches the pattern is accepted without checking that the series exists", () => {
    expect(parseWith("loans[1].rate.fact_prefix", "some_source.no_such_series").ok).toBe(true);
  });
});

describe("AC9: secret fields hold only secret:<name>", () => {
  const secretFields = [
    "banks[0].credentials_ref",
    "banks[1].credentials_ref",
    "actual.budget_ref",
    "actual.api_key_ref",
    "store.path_ref",
    "store.key_ref",
  ];
  const badSecrets = [
    "abc123token", // SPEC synthetic example: an inline token
    "secret:", // empty name
    "secret:Upper", // uppercase name
    "secret:-leading-dash",
    "secret:has space",
    "secret:under_score",
    "SECRET:name",
    "env:name",
    "secret:name:extra",
    "",
  ];
  for (const path of secretFields) {
    for (const value of badSecrets) {
      it(`${path}: ${JSON.stringify(value)} → invalid-schema at ${path}`, () => {
        expectIssueAt(parseWith(path, value), "invalid-schema", path);
      });
    }
  }

  it("a secret field given as a number or null is rejected", () => {
    expectIssueAt(parseWith("store.key_ref", 12345), "invalid-schema", "store.key_ref");
    expectIssueAt(parseWith("store.key_ref", null), "invalid-schema", "store.key_ref");
  });

  it("secret:<name> with lowercase letters, digits and dashes is accepted and kept as written", () => {
    const config = valueOf(parseWith("store.key_ref", "secret:0-store-key-2"));
    expect(config.store.key_ref).toBe("secret:0-store-key-2");
  });
});

describe("AC11: ids are unique within their list and match the id pattern", () => {
  it("a duplicate bank id is rejected", () => {
    const result = parseEdited((c) => setAt(c, "banks[1].id", "bank-a"));
    expectIssueWithin(result, "invalid-schema", "banks");
  });

  it("a duplicate account id is rejected", () => {
    expectIssueWithin(parseWith("accounts[1].id", "acc-001"), "invalid-schema", "accounts");
  });

  it("a duplicate loan id is rejected", () => {
    expectIssueWithin(parseWith("loans[1].id", "loan-x"), "invalid-schema", "loans");
  });

  const badIds = ["Bank-A", "-bank", "bank_a", "bank a", "bank.a", "", "bänk"];
  for (const list of ["banks", "accounts", "loans"]) {
    for (const id of badIds) {
      it(`${list}[0].id ${JSON.stringify(id)} → invalid-schema at ${list}[0].id`, () => {
        expectIssueAt(parseWith(`${list}[0].id`, id), "invalid-schema", `${list}[0].id`);
      });
    }
  }

  it("a profiles key that does not match the id pattern is rejected", () => {
    const result = parseEdited((c) => {
      const profiles = c.profiles as JsonObject;
      profiles.Profile_B = profiles["profile-b"] as Json;
      deleteAt(c, "profiles.profile-b");
      setAt(c, "banks[1].profile", "Profile_B");
    });
    expectIssueWithin(result, "invalid-schema", "profiles");
  });

  it("ids that start with a digit and contain dashes are accepted", () => {
    const result = parseEdited((c) => {
      setAt(c, "accounts[0].id", "0-acc");
      setAt(c, "loans[0].detection.from_account", "0-acc");
    });
    expect(result.ok).toBe(true);
  });
});

describe("AC12: cross-references return invalid-reference", () => {
  it("a bank profile not in profiles → invalid-reference at banks[1].profile", () => {
    expectIssueAt(
      parseWith("banks[1].profile", "profile-z"),
      "invalid-reference",
      "banks[1].profile",
    );
  });

  it("SPEC example: accounts[0].bank: bank-z (no such bank) → invalid-reference at accounts[0].bank", () => {
    expectIssueAt(parseWith("accounts[0].bank", "bank-z"), "invalid-reference", "accounts[0].bank");
  });

  it("a loan whose detection.from_account does not exist → invalid-reference", () => {
    expectIssueAt(
      parseWith("loans[0].detection.from_account", "acc-999"),
      "invalid-reference",
      "loans[0].detection.from_account",
    );
  });

  it("profile: null needs no entry in profiles", () => {
    const result = parseEdited((c) => {
      // T011 E7: an enable-banking bank needs a profile, so make bank 1 an sb1 bank here.
      setAt(c, "banks[1].adapter", "sb1");
      deleteAt(c, "banks[1].aspsp");
      setAt(c, "banks[1].profile", null);
      setAt(c, "profiles", {});
    });
    expect(result.ok).toBe(true);
  });
});

describe("AC13: loan rules", () => {
  it("neither monthly_payment_ore nor the principal/term/start set is rejected", () => {
    expectIssueWithin(
      parseEdited((c) => deleteAt(c, "loans[1].monthly_payment_ore")),
      "invalid-schema",
      "loans[1]",
    );
  });

  for (const missing of ["principal_ore", "term_months", "start_date"]) {
    it(`without monthly_payment_ore, a set missing ${missing} is rejected`, () => {
      expectIssueWithin(
        parseEdited((c) => deleteAt(c, `loans[0].${missing}`)),
        "invalid-schema",
        "loans[0]",
      );
    });
  }

  it("both monthly_payment_ore and the full set are allowed", () => {
    expect(parseWith("loans[0].monthly_payment_ore", 120000).ok).toBe(true);
  });

  it("detection without any matcher is rejected", () => {
    const result = parseEdited((c) => {
      deleteAt(c, "loans[0].detection.payee_name_contains");
    });
    expectIssueWithin(result, "invalid-schema", "loans[0].detection");
  });

  for (const matcher of ["payee_account", "kid", "payee_name_contains"]) {
    it(`detection with only ${matcher} is accepted`, () => {
      const result = parseWith("loans[0].detection", {
        from_account: "acc-001",
        [matcher]: "SYNTHETIC",
      });
      expect(result.ok).toBe(true);
    });
  }

  for (const value of ["bullet", "Annuity", "", null] as Json[]) {
    it(`amortisation ${JSON.stringify(value)} → invalid-schema at loans[0].amortisation`, () => {
      expectIssueAt(
        parseWith("loans[0].amortisation", value),
        "invalid-schema",
        "loans[0].amortisation",
      );
    });
  }

  it("a missing amortisation is rejected (it is never inferred)", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "loans[0].amortisation")),
      "invalid-schema",
      "loans[0].amortisation",
    );
  });

  it("SPEC loan example is valid and fees_per_payment_ore defaults to ZERO", () => {
    const loan = valueOf(parseConfig(validConfig(), FILE)).loans[0];
    expect(loan?.id).toBe("loan-x");
    expect(loan?.fees_per_payment_ore).toBe(ZERO);
    expect(loan?.amortisation).toBe("serial");
    expect(loan?.monthly_payment_ore).toBeUndefined();
  });

  it("a given fees_per_payment_ore is kept", () => {
    expect(valueOf(parseConfig(validConfig(), FILE)).loans[1]?.fees_per_payment_ore).toBe(5000);
  });

  it("loan kind outside student/mortgage/other is rejected", () => {
    expectIssueAt(parseWith("loans[0].kind", "car"), "invalid-schema", "loans[0].kind");
  });

  it("term_months 0 is rejected and 1 is accepted", () => {
    expectIssueAt(parseWith("loans[0].term_months", 0), "invalid-schema", "loans[0].term_months");
    expect(parseWith("loans[0].term_months", 1).ok).toBe(true);
  });

  it("balance_entry other than monthly_manual is rejected", () => {
    expectIssueAt(
      parseWith("loans[0].balance_entry", "automatic"),
      "invalid-schema",
      "loans[0].balance_entry",
    );
  });
});

describe("AC14: tax withholding rules", () => {
  it("SPEC example: withholding table without table_number → invalid-schema at tax.table_number", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "tax.table_number")),
      "invalid-schema",
      "tax.table_number",
    );
  });

  it("withholding table with an empty table_number is rejected", () => {
    expectIssueAt(parseWith("tax.table_number", ""), "invalid-schema", "tax.table_number");
  });

  it("withholding percent without withholding_percent → invalid-schema at tax.withholding_percent", () => {
    const result = parseEdited((c) => {
      percentMethod(c);
      deleteAt(c, "tax.withholding_percent");
    });
    expectIssueAt(result, "invalid-schema", "tax.withholding_percent");
  });

  it("withholding table with withholding_percent → invalid-schema at tax.withholding_percent", () => {
    expectIssueAt(
      parseWith("tax.withholding_percent", "30"),
      "invalid-schema",
      "tax.withholding_percent",
    );
  });

  it("withholding percent with table_number → invalid-schema at tax.table_number", () => {
    const result = parseEdited((c) => {
      percentMethod(c);
      setAt(c, "tax.table_number", "SYNTHETIC-TABLE");
    });
    expectIssueAt(result, "invalid-schema", "tax.table_number");
  });

  it("withholding percent with withholding_percent alone is accepted", () => {
    const config = valueOf(parseEdited(percentMethod));
    expect(config.tax.withholding).toBe("percent");
    expect(config.tax.withholding_percent).toEqual(percent("30"));
    expect(config.tax.table_number).toBeUndefined();
  });

  it("withholding other than table or percent is rejected", () => {
    expectIssueAt(parseWith("tax.withholding", "none"), "invalid-schema", "tax.withholding");
  });

  for (const year of [1999, 2101, 2030.5]) {
    it(`income_year ${String(year)} is rejected`, () => {
      expectIssueAt(parseWith("tax.income_year", year), "invalid-schema", "tax.income_year");
    });
  }

  for (const year of [2000, 2100]) {
    it(`income_year ${String(year)} is accepted`, () => {
      expect(parseWith("tax.income_year", year).ok).toBe(true);
    });
  }

  it("finnmark_zone must be a boolean", () => {
    expectIssueAt(parseWith("tax.finnmark_zone", "false"), "invalid-schema", "tax.finnmark_zone");
  });
});

describe("AC15: sync rules", () => {
  it('SPEC example: sync.times ["16:00", "06:00"] (unsorted) → invalid-schema at sync.times', () => {
    expectIssueAt(parseWith("sync.times", ["16:00", "06:00"]), "invalid-schema", "sync.times");
  });

  it("duplicate times are rejected", () => {
    expectIssueWithin(parseWith("sync.times", ["06:00", "06:00"]), "invalid-schema", "sync.times");
  });

  it("an empty list is rejected", () => {
    expectIssueAt(parseWith("sync.times", []), "invalid-schema", "sync.times");
  });

  for (const time of ["6:00", "24:00", "06:60", "0600", "06:00:00", "", "noon"]) {
    it(`malformed time ${JSON.stringify(time)} is rejected`, () => {
      expectIssueWithin(parseWith("sync.times", ["05:00", time]), "invalid-schema", "sync.times");
    });
  }

  it("00:00 and 23:59 are accepted, strictly ascending", () => {
    expect(parseWith("sync.times", ["00:00", "12:30", "23:59"]).ok).toBe(true);
  });

  for (const zone of ["Mars/Base_One", "Not a zone", ""]) {
    it(`unknown time zone ${JSON.stringify(zone)} → invalid-schema at sync.timezone`, () => {
      expectIssueAt(parseWith("sync.timezone", zone), "invalid-schema", "sync.timezone");
    });
  }

  it("another IANA zone the runtime accepts is accepted", () => {
    expect(parseWith("sync.timezone", "UTC").ok).toBe(true);
  });
});

describe("AC16: dates and integer ranges", () => {
  for (const date of [
    "2026-02-30",
    "2026-13-01",
    "2026-1-1",
    "20260101",
    "2026-01-01T00:00:00Z",
    "",
  ]) {
    it(`start_date ${JSON.stringify(date)} → invalid-schema at loans[0].start_date`, () => {
      expectIssueAt(
        parseWith("loans[0].start_date", date),
        "invalid-schema",
        "loans[0].start_date",
      );
    });
  }

  it("a leap day in a leap year is accepted", () => {
    expect(parseWith("loans[0].start_date", "2028-02-29").ok).toBe(true);
  });

  for (const day of [0, 32, 15.5, -1]) {
    it(`payment_day ${String(day)} → invalid-schema at loans[0].payment_day`, () => {
      expectIssueAt(
        parseWith("loans[0].payment_day", day),
        "invalid-schema",
        "loans[0].payment_day",
      );
    });
  }

  for (const day of [1, 31]) {
    it(`payment_day ${String(day)} is accepted`, () => {
      expect(parseWith("loans[0].payment_day", day).ok).toBe(true);
    });
  }

  it("consent_days 0 is rejected and 1 is accepted", () => {
    expectIssueAt(
      parseWith("profiles.profile-b.consent_days", 0),
      "invalid-schema",
      "profiles.profile-b.consent_days",
    );
    expect(parseWith("profiles.profile-b.consent_days", 1).ok).toBe(true);
  });

  it("an empty consent_warn_days is rejected", () => {
    expectIssueAt(
      parseWith("alerts.consent_warn_days", []),
      "invalid-schema",
      "alerts.consent_warn_days",
    );
  });

  it("consent_warn_days with 0 or a duplicate is rejected", () => {
    expectIssueWithin(
      parseWith("alerts.consent_warn_days", [14, 0]),
      "invalid-schema",
      "alerts.consent_warn_days",
    );
    expectIssueWithin(
      parseWith("alerts.consent_warn_days", [3, 3]),
      "invalid-schema",
      "alerts.consent_warn_days",
    );
  });

  it("an empty or duplicated dedup_fields is rejected", () => {
    expectIssueWithin(
      parseWith("profiles.profile-b.dedup_fields", []),
      "invalid-schema",
      "profiles.profile-b.dedup_fields",
    );
    expectIssueWithin(
      parseWith("profiles.profile-b.dedup_fields", ["amount", "amount"]),
      "invalid-schema",
      "profiles.profile-b.dedup_fields",
    );
  });

  for (const path of [
    "profiles.profile-b.booking_date_field",
    "accounts[0].nickname",
    "loans[0].nickname",
    "banks[0].institution",
  ]) {
    it(`an empty ${path} is rejected`, () => {
      expectIssueAt(parseWith(path, ""), "invalid-schema", path);
    });
  }

  it("alerts.to that is not an e-mail address is rejected", () => {
    expectIssueAt(parseWith("alerts.to", "not-an-address"), "invalid-schema", "alerts.to");
  });

  for (const [path, value] of [
    ["banks[0].adapter", "screen-scraper"],
    ["accounts[0].kind", "piggy_bank"],
    ["profiles.profile-b.amount_sign", "debit_both"],
    ["hosting.access", "public"],
    ["alerts.channel", "sms"],
  ] as const) {
    it(`${path} outside its closed list is rejected`, () => {
      expectIssueAt(parseWith(path, value), "invalid-schema", path);
    });
  }
});

describe("AC17: actual.server_url", () => {
  for (const url of [
    "http://actual.example",
    "http://actual.example:5006",
    "/relative/path",
    "actual.example",
    "ftp://actual.example",
    "",
  ]) {
    it(`${JSON.stringify(url)} → invalid-schema at actual.server_url`, () => {
      expectIssueAt(parseWith("actual.server_url", url), "invalid-schema", "actual.server_url");
    });
  }

  for (const url of [
    "https://actual.example",
    "https://actual.example:5006/budget",
    "http://localhost:5006",
  ]) {
    it(`${JSON.stringify(url)} is accepted`, () => {
      expect(parseWith("actual.server_url", url).ok).toBe(true);
    });
  }
});

describe("AC18: the returned config is deeply frozen", () => {
  it("every object and array in the returned config is frozen", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    for (const node of reachable(config)) expect(Object.isFrozen(node)).toBe(true);
  });

  it("assigning to a nested field throws in strict mode", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    expect(() => {
      (config.sync.times as string[])[0] = "07:00";
    }).toThrow(TypeError);
    expect(() => {
      (config.loans[0]?.detection as { from_account: string }).from_account = "acc-002";
    }).toThrow(TypeError);
    expect(() => {
      (config.profiles["profile-b"] as { consent_days: number }).consent_days = 1;
    }).toThrow(TypeError);
  });

  it("loadConfig also returns a deeply frozen config", async () => {
    const { loadConfig } = await import("./index.js");
    const { repoPath } = await import("../../tests/helpers/json.js");
    const config = valueOf(loadConfig(repoPath(VALID_CONFIG_FILE)));
    for (const node of reachable(config)) expect(Object.isFrozen(node)).toBe(true);
  });

  it("the caller's input object is not frozen or changed by parseConfig", () => {
    const input = validConfig();
    const before = JSON.stringify(input);
    parseConfig(input, FILE);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(input)).toBe(false);
  });
});
