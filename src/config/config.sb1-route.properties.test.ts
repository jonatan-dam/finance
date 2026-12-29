// T154 config, criterion SO12: property-test invariants for the settings of the SB1 route (src/config/SPEC.md
// § Invariants › Property-test invariants (T154)). The generators cover `adapters.sb1` and `bank_key` absent,
// valid and invalid, both adapters on each of the two banks, and integers inside, at and outside all limits.
// Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// The import also fixes the fast-check seed and run count (fc.configureGlobal).
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SB1 = "adapters.sb1";
const EB = "adapters.enable_banking";
const keyPath = (index: number) => `banks[${String(index)}].bank_key`;

// ---- Reference rules (SPEC § Validation rules (T154)) ----

const LIMITS = {
  max_retries: { min: 0, max: 10 },
  retry_backoff_ms: { min: 0, max: 60000 },
  max_pages: { min: 1, max: 1000 },
  request_timeout_ms: { min: 1, max: 600000 },
} as const;
type IntegerField = keyof typeof LIMITS;
const INTEGER_FIELDS = Object.keys(LIMITS) as IntegerField[];
const FIELDS = ["redirect_url", ...INTEGER_FIELDS];

const isWithin = (field: IntegerField, n: number) =>
  Number.isSafeInteger(n) && n >= LIMITS[field].min && n <= LIMITS[field].max;

/** The pattern as a whole; without the flag m, `$` matches only at the end of the string. */
const isKey = (x: unknown): boolean => typeof x === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(x);

// ---- Generators ----

const VALID_URLS = [
  "https://app.example",
  "https://app.example/consent/callback",
  "https://app.example:8443/cb",
  "https://App.Example/cb",
  "https://app.example/cb?x=1",
  "https://app.example/cb?u=a%40b",
  "https://app.example/cb?state=1",
  "http://localhost",
  "http://localhost:8080/cb",
] as const;
const validUrlArb = fc.constantFrom(...VALID_URLS);

/** URL-like strings: a good or bad start, and pieces that include every kind of forbidden character. */
const urlLikeArb = fc
  .tuple(
    fc.constantFrom(
      ...["https://app.example", "https://", "http://localhost", "http://app.example", "HTTPS://"],
      ...["https:", "ftp://app.example", " https://app.example", "https://%61pp.example", ""],
    ),
    fc.array(
      fc.constantFrom(
        ...["/", "cb", "?", "x=1", ":", "8080", "0", "65536", ".", "%40", "A", "[::1]"],
        ...["#", "@", "\\", " ", "\t", "\n", "\u0000", "\u007f", "\u00a0", "\u2028", "ø"],
      ),
      { maxLength: 5 },
    ),
  )
  .map(([start, parts]) => start + parts.join(""));

const jsonArb = fc.jsonValue().map((value) => value as Json);

/** An integer within the limits of `field`; both ends are common. */
const withinArb = (field: IntegerField) => {
  const { min, max } = LIMITS[field];
  return fc.oneof(fc.constantFrom(min, max), fc.integer({ min, max }));
};
/** A safe integer but -0; the limits and their neighbours are common. */
const integerArb = (field: IntegerField) => {
  const { min, max } = LIMITS[field];
  return fc
    .oneof(
      fc.constantFrom(min - 1, min, max, max + 1),
      fc.constantFrom(-MAX, -1, 0, 1, MAX),
      fc.integer({ min, max }),
      fc.integer({ min: -MAX, max: MAX }),
    )
    .filter((n) => !Object.is(n, -0));
};
/** A field of the section with any safe integer for it. */
const fieldAndIntegerArb = fc.oneof(
  ...INTEGER_FIELDS.map((field) => integerArb(field).map((n) => ({ field, n }))),
);

const validSectionArb: fc.Arbitrary<JsonObject> = fc.record(
  {
    redirect_url: validUrlArb,
    max_retries: withinArb("max_retries"),
    retry_backoff_ms: withinArb("retry_backoff_ms"),
    max_pages: withinArb("max_pages"),
    request_timeout_ms: withinArb("request_timeout_ms"),
  },
  { noNullPrototype: true },
);
/** A section with one problem: no object, a missing or unknown key, a bad URL or a bad integer. */
const invalidSectionArb: fc.Arbitrary<Json> = fc.oneof(
  fc.constantFrom<Json[]>(null, true, 1, "x", [], {}),
  fc
    .tuple(validSectionArb, fc.constantFrom(...FIELDS))
    .map(([section, field]) => deleteAt({ ...section }, field)),
  validSectionArb.map((section) => ({ ...section, extra: 1 })),
  validSectionArb.map((section) => ({ ...section, redirect_url: "http://app.example/cb" })),
  fc
    .tuple(validSectionArb, fieldAndIntegerArb)
    .filter(([, { field, n }]) => !isWithin(field, n))
    .map(([section, { field, n }]) => ({ ...section, [field]: n })),
  fc
    .tuple(
      validSectionArb,
      fc.constantFrom(...INTEGER_FIELDS),
      fc.constantFrom<Json[]>(2.5, "5", null),
    )
    .map(([section, field, value]) => ({ ...section, [field]: value })),
);

const KEY_CHARACTERS = Array.from("abcxyzABCXYZ0189._-");
const BAD_CHARACTERS = Array.from(" /&=%?#@:+,~å\n\t\u0000\u00a0");
const keyCharacterArb = fc.constantFrom(...KEY_CHARACTERS);
/** A string of the pattern; the lengths 1 and 64 are common. */
const validKeyArb = fc.oneof(
  fc.string({ unit: keyCharacterArb, minLength: 1, maxLength: 1 }),
  fc.string({ unit: keyCharacterArb, minLength: 1, maxLength: 64 }),
  fc.string({ unit: keyCharacterArb, minLength: 64, maxLength: 64 }),
);
/** A string of the pattern with one other character put in anywhere, often at the end. */
const badCharacterKeyArb = fc
  .tuple(
    fc.string({ unit: keyCharacterArb, maxLength: 63 }),
    fc.constantFrom(...BAD_CHARACTERS),
    fc.oneof(fc.constant(63), fc.nat({ max: 63 })),
  )
  .map(([key, bad, at]) => key.slice(0, at) + bad + key.slice(at));
/** Any string; those close to the pattern are common. */
const keyStringArb = fc.oneof(
  validKeyArb,
  badCharacterKeyArb,
  fc.constant(""),
  fc.string({ unit: keyCharacterArb, minLength: 65, maxLength: 66 }),
  fc.string({ unit: "binary", maxLength: 70 }),
);
const invalidKeyArb: fc.Arbitrary<Json> = fc
  .oneof(keyStringArb, jsonArb, fc.constantFrom<Json[]>(1, null, true, [], {}, ["bank-x"]))
  .filter((value) => !isKey(value));

type Adapter = "sb1" | "enable-banking";
/** One of the two banks of the fixture; `key` undefined is an absent `bank_key`. */
type Bank = { readonly adapter: Adapter; readonly key: Json | undefined };
/** The generated parts of a config; everything else is the synthetic fixture. */
type Parts = {
  readonly banks: readonly [Bank, Bank];
  /** `adapters.sb1`; undefined is an absent section. */
  readonly sb1: Json | undefined;
  /** Whether `adapters.enable_banking` is there when no bank needs it. */
  readonly keepEb: boolean;
};

const adapterArb = fc.constantFrom<Adapter[]>("sb1", "enable-banking");
/** A valid bank: `bank_key` absent, or valid and on an `sb1` bank. */
const validBankArb: fc.Arbitrary<Bank> = fc
  .record({ adapter: adapterArb, key: fc.option(validKeyArb, { nil: undefined }) })
  .map(({ adapter, key }) => ({ adapter, key: adapter === "sb1" ? key : undefined }));
/** Any bank: `bank_key` absent, valid or invalid, on either adapter. */
const mixedBankArb: fc.Arbitrary<Bank> = fc.oneof(
  { weight: 4, arbitrary: validBankArb },
  { weight: 1, arbitrary: fc.record({ adapter: adapterArb, key: validKeyArb }) },
  { weight: 1, arbitrary: fc.record({ adapter: adapterArb, key: invalidKeyArb }) },
);
const optionalSectionArb = fc.option(validSectionArb, { nil: undefined });

const validPartsArb: fc.Arbitrary<Parts> = fc.record({
  banks: fc.tuple(validBankArb, validBankArb),
  sb1: optionalSectionArb,
  keepEb: fc.boolean(),
});
const mixedPartsArb: fc.Arbitrary<Parts> = fc.record({
  banks: fc.tuple(mixedBankArb, mixedBankArb),
  sb1: fc.oneof(
    { weight: 3, arbitrary: optionalSectionArb },
    { weight: 1, arbitrary: invalidSectionArb },
  ),
  keepEb: fc.boolean(),
});
const indexArb = fc.constantFrom<(0 | 1)[]>(0, 1);

// ---- Building and reading configs ----

/** `parts` with banks[index] replaced. */
const withBank = (parts: Parts, index: 0 | 1, bank: Bank): Parts => ({
  ...parts,
  banks: index === 0 ? [bank, parts.banks[1]] : [parts.banks[0], bank],
});

/** The synthetic fixture with the generated parts. */
function build({ banks, sb1, keepEb }: Parts): JsonObject {
  const c = validConfig();
  for (const [index, { adapter, key }] of banks.entries()) {
    const path = `banks[${String(index)}]`;
    setAt(c, `${path}.adapter`, adapter);
    setAt(c, `${path}.profile`, "profile-b");
    if (adapter === "sb1") deleteAt(c, `${path}.aspsp`);
    else setAt(c, `${path}.aspsp`, { name: "Example Bank", country: "NO" });
    if (key !== undefined) setAt(c, `${path}.bank_key`, structuredClone(key));
  }
  if (!keepEb && banks.every(({ adapter }) => adapter === "sb1")) deleteAt(c, EB);
  if (sb1 !== undefined) setAt(c, SB1, structuredClone(sb1));
  return c;
}
const parse = (parts: Parts) => parseConfig(build(parts), FILE);

/** Kind and path of every issue; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>) =>
  result.ok ? [] : issuesOf(result).map(({ kind, path }) => ({ kind, path }));
const issueAt = (path: string) => ({ kind: "invalid-schema", path });

/** A copy of `object` without `key`. */
const without = (object: object, key: string): object =>
  Object.fromEntries(Object.entries(object).filter(([name]) => name !== key));

/** Counts the kinds of cases that a property has seen; every kind named at the start must occur. */
function counter(...kinds: string[]) {
  const seen = new Map(kinds.map((kind) => [kind, 0]));
  return {
    count(kind: string): void {
      const n = seen.get(kind);
      if (n === undefined) throw new Error(`test bug: unknown kind of case "${kind}"`);
      seen.set(kind, n + 1);
    },
    expectAllSeen(): void {
      for (const [kind, n] of seen) expect(n, kind).toBeGreaterThan(0);
    },
  };
}

// ---- Invariants ----

describe("SO12 property: in every ok config, adapters.sb1 and every bank_key follow their rules", () => {
  it("the section has exactly the five fields with its integers within the limits; each bank_key matches the pattern and is on an sb1 bank", () => {
    const seen = counter("rejected", "ok with section", "ok without section", "ok with bank_key");
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.count("rejected");
          return;
        }
        const { adapters, banks } = result.value;
        seen.count("sb1" in adapters ? "ok with section" : "ok without section");
        if ("sb1" in adapters) {
          const section = adapters.sb1 as unknown as Record<string, unknown>;
          expect(Object.keys(section).sort()).toEqual([...FIELDS].sort());
          expect(typeof section.redirect_url).toBe("string");
          for (const field of INTEGER_FIELDS) {
            const n = section[field];
            expect(typeof n === "number" && isWithin(field, n), `${field} ${String(n)}`).toBe(true);
          }
        }
        for (const bank of banks) {
          if (!("bank_key" in bank)) continue;
          seen.count("ok with bank_key");
          expect(isKey(bank.bank_key), JSON.stringify(bank.bank_key)).toBe(true);
          expect(bank.adapter).toBe("sb1");
        }
      }),
    );
    seen.expectAllSeen();
  });
});

describe("SO12 property: the returned adapters.sb1 and each bank_key are those of the input", () => {
  it("each is returned unchanged, and is absent when the input has none", () => {
    const seen = counter(
      ...["section", "no section", "no enable_banking section", "bank_key", "no bank_key"],
      ...["sb1 bank", "enable-banking bank"],
    );
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const { adapters, banks } = valueOf(parse(parts));
        seen.count(parts.sb1 === undefined ? "no section" : "section");
        if (!("enable_banking" in adapters)) seen.count("no enable_banking section");
        expect("sb1" in adapters).toBe(parts.sb1 !== undefined);
        expect(adapters.sb1).toStrictEqual(parts.sb1);
        expect(banks).toHaveLength(2);
        for (const [index, { adapter, key }] of parts.banks.entries()) {
          seen.count(`${adapter} bank`);
          seen.count(key === undefined ? "no bank_key" : "bank_key");
          const bank = banks[index];
          expect(bank !== undefined && "bank_key" in bank).toBe(key !== undefined);
          expect(bank?.bank_key).toBe(key);
        }
      }),
    );
    seen.expectAllSeen();
  });
});

describe("SO12 property: for any safe integer n but -0 in one of the four integers, the config is valid exactly when n is within the limits", () => {
  it("an n outside the limits gives exactly one issue, at that field", () => {
    const positions = ["below", "at min", "inside", "at max", "above"];
    const seen = counter(...INTEGER_FIELDS.flatMap((f) => positions.map((p) => `${f} ${p}`)));
    const positionOf = (field: IntegerField, n: number) => {
      const { min, max } = LIMITS[field];
      if (n < min) return "below";
      if (n > max) return "above";
      if (n === min) return "at min";
      return n === max ? "at max" : "inside";
    };
    fc.assert(
      fc.property(validPartsArb, validSectionArb, fieldAndIntegerArb, (parts, section, change) => {
        const { field, n } = change;
        seen.count(`${field} ${positionOf(field, n)}`);
        const result = parse({ ...parts, sb1: { ...section, [field]: n } });
        expect(result.ok).toBe(isWithin(field, n));
        expect(foundIssues(result)).toEqual(isWithin(field, n) ? [] : [issueAt(`${SB1}.${field}`)]);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("SO12 property: redirect_url follows the same rule in both sections", () => {
  it("any JSON value is valid in both or in neither; then each config has exactly one issue, at its own path, with the same message", () => {
    const seen = counter("accepted", "refused string", "refused other value");
    const valueArb: fc.Arbitrary<Json> = fc.oneof(
      validUrlArb,
      urlLikeArb,
      fc.string({ unit: "binary", maxLength: 40 }),
      jsonArb,
    );
    fc.assert(
      fc.property(validPartsArb, validSectionArb, valueArb, (parts, section, value) => {
        const parseWith = (path: string) => {
          const c = build({ ...parts, sb1: section, keepEb: true });
          return parseConfig(setAt(c, `${path}.redirect_url`, structuredClone(value)), FILE);
        };
        const own = parseWith(SB1);
        const other = parseWith(EB);
        expect(own.ok).toBe(other.ok);
        if (own.ok || other.ok) {
          seen.count("accepted");
          return;
        }
        seen.count(typeof value === "string" ? "refused string" : "refused other value");
        expect(foundIssues(own)).toEqual([issueAt(`${SB1}.redirect_url`)]);
        expect(foundIssues(other)).toEqual([issueAt(`${EB}.redirect_url`)]);
        expect(issuesOf(own)[0]?.message).toBe(issuesOf(other)[0]?.message);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("SO12 property: for any string as the bank_key of an sb1 bank, the config is valid exactly when it matches the pattern", () => {
  it("a string that does not match gives exactly one issue, at that bank_key", () => {
    const seen = counter(
      ...["length 1", "length 64", "other match", "empty", "too long", "line break at the end"],
      ...["other character", "banks[0]", "banks[1]"],
    );
    const kindOf = (s: string) => {
      if (isKey(s)) {
        if (s.length === 1) return "length 1";
        return s.length === 64 ? "length 64" : "other match";
      }
      if (s === "") return "empty";
      if (/^[A-Za-z0-9._-]+$/.test(s)) return "too long";
      return s.endsWith("\n") && isKey(s.slice(0, -1))
        ? "line break at the end"
        : "other character";
    };
    fc.assert(
      fc.property(validPartsArb, indexArb, keyStringArb, (parts, index, s) => {
        seen.count(kindOf(s));
        seen.count(`banks[${String(index)}]`);
        const result = parse(withBank(parts, index, { adapter: "sb1", key: s }));
        expect(result.ok, JSON.stringify(s)).toBe(isKey(s));
        expect(foundIssues(result)).toEqual(isKey(s) ? [] : [issueAt(keyPath(index))]);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("SO12 property: removing adapters.sb1 or a bank_key keeps a valid config valid and changes nothing else", () => {
  it("removing adapters.sb1 removes only that key from the returned config", () => {
    const seen = counter("an sb1 bank", "no sb1 bank");
    fc.assert(
      fc.property(validPartsArb, validSectionArb, (parts, section) => {
        const hasSb1Bank = parts.banks.some(({ adapter }) => adapter === "sb1");
        seen.count(hasSb1Bank ? "an sb1 bank" : "no sb1 bank");
        const before = valueOf(parse({ ...parts, sb1: section }));
        const after = valueOf(parse({ ...parts, sb1: undefined }));
        expect(before.adapters.sb1).toStrictEqual(section);
        expect(after).toStrictEqual({ ...before, adapters: without(before.adapters, "sb1") });
      }),
    );
    seen.expectAllSeen();
  });

  it("removing the bank_key of a bank removes only that key from the returned config", () => {
    const seen = counter("banks[0]", "banks[1]", "the other bank has one", "the other has none");
    fc.assert(
      fc.property(validPartsArb, indexArb, validKeyArb, (parts, index, key) => {
        seen.count(`banks[${String(index)}]`);
        const other = parts.banks[index === 0 ? 1 : 0];
        seen.count(other.key === undefined ? "the other has none" : "the other bank has one");
        const before = valueOf(parse(withBank(parts, index, { adapter: "sb1", key })));
        const after = valueOf(parse(withBank(parts, index, { adapter: "sb1", key: undefined })));
        expect(before.banks[index]?.bank_key).toBe(key);
        const banks = before.banks.map((bank, i) =>
          i === index ? without(bank, "bank_key") : bank,
        );
        expect(after).toStrictEqual({ ...before, banks });
      }),
    );
    seen.expectAllSeen();
  });
});

describe("SO12 property: adding a bank_key to an enable-banking bank of a valid config makes it invalid", () => {
  it("a well-formed key gives one issue at that bank_key, and any other value gives two there", () => {
    const seen = counter("well-formed", "other string", "other value", "banks[0]", "banks[1]");
    const valueArb: fc.Arbitrary<Json> = fc.oneof(validKeyArb, invalidKeyArb);
    fc.assert(
      fc.property(validPartsArb, indexArb, valueArb, (parts, index, value) => {
        seen.count(`banks[${String(index)}]`);
        if (isKey(value)) seen.count("well-formed");
        else seen.count(typeof value === "string" ? "other string" : "other value");
        const bank = (adapter: Adapter, key: Json | undefined) =>
          withBank(parts, index, { adapter, key });
        // The controls: the bank loads without the key, and a key loads there on an sb1 bank.
        valueOf(parse(bank("enable-banking", undefined)));
        valueOf(parse(bank("sb1", "bank-x")));
        const issue = issueAt(keyPath(index));
        expect(foundIssues(parse(bank("enable-banking", value)))).toEqual(
          isKey(value) ? [issue] : [issue, issue],
        );
      }),
    );
    seen.expectAllSeen();
  });
});
