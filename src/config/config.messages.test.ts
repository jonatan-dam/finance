// T002 config: no issue message echoes a value from the input file
// (src/config/SPEC.md § Instance config › Acceptance criterion 10 and the property-test invariant
// "No issue.message contains a value from the input (fuzzed string and number values)").
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, leafPaths, setAt, tempDir, writeFile } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigIssue } from "./index.js";
import { loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

function expectNoEcho(issues: readonly ConfigIssue[], values: readonly string[]): void {
  for (const issue of issues) {
    for (const value of values) {
      expect(issue.message, `message at "${issue.path}" echoes an input value`).not.toContain(
        value,
      );
      expect(
        issue.message.toLowerCase(),
        `message at "${issue.path}" echoes an input value`,
      ).not.toContain(value.toLowerCase());
    }
  }
}

describe("AC10: no issue message contains a string or number value from the input file", () => {
  it("distinctive synthetic values in every field type, valid and invalid, never appear in a message", () => {
    const c = validConfig();
    // Valid fields with distinctive values (they must not leak into messages about other fields).
    const valid: [string, string | number][] = [
      ["banks[0].institution", "Inst-Qx7vA"],
      ["accounts[0].nickname", "Nick-Qx7vB"],
      ["loans[0].nickname", "Loan-Qx7vC"],
      ["loans[0].detection.payee_name_contains", "Payee-Qx7vD"],
      ["loans[1].detection.payee_account", "Acct-Qx7vE"],
      ["loans[1].detection.kid", "Kid-Qx7vF"],
      ["tax.table_number", "Table-Qx7vG"],
      ["profiles.profile-b.booking_date_field", "Field-Qx7vH"],
      ["alerts.to", "qx7vi-mail@example.com"],
      ["loans[1].fees_per_payment_ore", 7362811],
      ["alerts.tax_card_gap_ore", 5928173],
    ];
    // Invalid fields with distinctive values, one per field type.
    const invalid: [string, string | number | string[]][] = [
      ["banks[1].credentials_ref", "tok-Qx7vJ-inline-secret"], // fake inline secret
      ["actual.api_key_ref", "secret:Qx7vK-UPPER"],
      ["loans[0].principal_ore", 73194.5], // fraction
      ["loans[1].monthly_payment_ore", "88213907"], // money as a string
      ["alerts.balance_mismatch_tolerance_ore", -66127], // negative money
      ["tax.expected_interest_ore", 2 ** 53 + 2], // unsafe integer 9007199254740994
      ["loans[0].rate.value", 7.913], // rate as a number
      ["tax.holiday_pay_rate", "rate-Qx7vL"], // non-decimal rate string
      ["loans[0].start_date", "2031-02-30"], // impossible date
      ["loans[0].payment_day", 4817], // integer out of range
      ["tax.income_year", 3141],
      ["sync.times", ["25:61"]],
      ["sync.timezone", "Mars/Qx7vM"],
      ["actual.server_url", "http://host-qx7vn.example"],
      ["accounts[1].bank", "bank-qx7vo"], // reference to no bank
      ["banks[1].profile", "profile-qx7vp"], // reference to no profile
      ["accounts[0].kind", "Kind-Qx7vQ"], // outside a closed list
      ["version", 6271],
      ["accounts[0].on_budget", "Bool-Qx7vR"],
      ["accounts[1].colour", "Unknown-Qx7vS"], // value of an unknown key
    ];
    for (const [path, value] of [...valid, ...invalid]) setAt(c, path, value);

    const issues = issuesOf(parseConfig(c, FILE));
    expect(issues.length).toBeGreaterThanOrEqual(invalid.length);
    const values = [...valid, ...invalid].flatMap(([, v]) =>
      Array.isArray(v) ? v.map(String) : [String(v)],
    );
    expectNoEcho(issues, [...values, "Qx7v"]);
  });

  it("invalid JSON text never appears in the invalid-json message", () => {
    const secret = "tok-Wz5kT-not-a-real-secret";
    const path = writeFile(
      tempDir(),
      "instance.json",
      `{"version": 1, "token": "${secret}" ,, "x": Wz5kU }`,
    );
    const issues = issuesOf(loadConfig(path));
    expect(issues[0]?.kind).toBe("invalid-json");
    expectNoEcho(issues, [secret, "Wz5k"]);
  });

  it("invalid JSON whose error is at the very start does not echo the text either", () => {
    const path = writeFile(tempDir(), "instance.json", "Wz5kV-plain-text-not-json");
    const issues = issuesOf(loadConfig(path));
    expect(issues[0]?.kind).toBe("invalid-json");
    expectNoEcho(issues, ["Wz5kV", "plain-text"]);
  });

  it("formatted output for leaking cases carries the path but not the value", async () => {
    const { formatConfigIssues } = await import("./index.js");
    const c = validConfig();
    setAt(c, "banks[0].credentials_ref", "abc123token");
    const result = parseConfig(c, FILE);
    if (result.ok) throw new Error("expected rejection");
    const text = formatConfigIssues(result.error);
    expect(text).toContain("banks[0].credentials_ref");
    expect(text).not.toContain("abc123token");
  });
});

describe("property: no issue message contains a fuzzed string or number value from the input", () => {
  const leaves = leafPaths(validConfig()).filter((p) => !p.startsWith("_"));
  const maxSafeText = String(Number.MAX_SAFE_INTEGER);

  const fuzzString = fc.stringMatching(/^[a-z0-9]{6,12}$/).map((s) => `Zq${s}`);
  const fuzzNumber = fc
    .tuple(
      fc.integer({ min: 10_000_000, max: 99_999_999 }),
      fc.constantFrom(0, 0.5),
      fc.constantFrom(1, -1),
    )
    .map(([n, frac, sign]) => sign * (n + frac))
    .filter((n) => !maxSafeText.includes(String(Math.abs(Math.trunc(n)))));

  it("one leaf replaced by a fuzzed string", () => {
    fc.assert(
      fc.property(fc.constantFrom(...leaves), fuzzString, (path, value) => {
        const c: JsonObject = validConfig();
        setAt(c, path, value);
        const result = parseConfig(c, FILE);
        if (result.ok) return; // some string fields accept any text; nothing to check
        expectNoEcho(result.error.issues, [value]);
      }),
    );
  });

  it("one leaf replaced by a fuzzed number", () => {
    fc.assert(
      fc.property(fc.constantFrom(...leaves), fuzzNumber, (path, value) => {
        const c: JsonObject = validConfig();
        setAt(c, path, value);
        const result = parseConfig(c, FILE);
        if (result.ok) return; // e.g. a large positive integer in a money field is valid
        expectNoEcho(result.error.issues, [String(value), String(Math.abs(value))]);
      }),
    );
  });

  it("several leaves replaced at once, mixed strings and numbers", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom(...leaves), { minLength: 2, maxLength: 6 }),
        fc.array(fc.oneof(fuzzString, fuzzNumber), { minLength: 6, maxLength: 6 }),
        (paths, values) => {
          const c: JsonObject = validConfig();
          paths.forEach((p, i) => setAt(c, p, values[i] ?? "Zqfallback"));
          const result = parseConfig(c, FILE);
          if (result.ok) return;
          expectNoEcho(
            result.error.issues,
            values
              .slice(0, paths.length)
              .map((v) => (typeof v === "number" ? String(Math.abs(v)) : v)),
          );
        },
      ),
    );
  });
});
