// T131 config, criterion BL12: property-test invariants for the rules of the baseline
// (src/config/SPEC.md § Invariants › Property-test invariants (T131)). The generators cover the section
// absent, valid and invalid, zero to several rules per list, repeated and different ids, and all four
// matcher fields. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  baseWithoutSection,
  foundIssues,
  LISTS,
  type ListName,
  SECTION,
} from "../../tests/helpers/baseline-rules.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

/** Limit for a property whose cases parse several configs each. */
const SLOW_TEST_MS = 60_000;

// ---- Reference rules (SPEC § Validation rules (T131)) ----

const ID = /^[a-z0-9][a-z0-9-]*$/;
const RESERVED_CATEGORY_ID = "unsorted";
const isRuleId = (list: ListName, id: string) =>
  ID.test(id) && id.length <= 64 && !(list === "categories" && id === RESERVED_CATEGORY_ID);
const isLabel = (s: string) => s.length >= 1 && s.length <= 100;

const TEXTS = ["party_account", "party_name_contains", "description_contains"] as const;
type TextField = (typeof TEXTS)[number];
/** Whether `s` has a character that counts for the field. */
const isText = (field: TextField, s: string) =>
  (field === "party_account" ? /[^\s.-]/ : /\S/).test(s);

// ---- Generators ----

type Matcher = { account?: string } & { [field in TextField]?: string };
type Rule = {
  id: string;
  label: string;
  match: Matcher[];
  monthly?: "average" | "newest";
  special_months?: "leave-out" | "count";
};
/** A section as written, so with fields left out. */
type Section = { from: string } & { [list in ListName]?: Rule[] };

/** The accounts on budget: `acc-001` of the fixture and one that `configWith` adds. */
const ON_BUDGET = ["acc-001", "acc-003"] as const;

const DAY_MS = 86_400_000;
const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const dateArb = fc.oneof(
  fc.constantFrom("0001-01-01", "2024-02-29", "2026-01-01", "9999-12-31"),
  fc
    .integer({ min: dayOf("0001-01-01"), max: dayOf("9999-12-31") })
    .map((day) => new Date(day * DAY_MS).toISOString().slice(0, 10)),
);

const idArb = (list: ListName) =>
  fc
    .oneof(
      fc.constantFrom("a", "0", "a-", "same", "loan-x", "acc-001", RESERVED_CATEGORY_ID),
      fc.constant("a".repeat(64)),
      fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,63}$/),
    )
    .filter((id) => isRuleId(list, id));

const labelArb = fc
  .oneof(
    fc.constantFrom("x", " ", "x".repeat(100), "😀".repeat(50)),
    fc.string({ unit: "binary", minLength: 1, maxLength: 100 }),
  )
  .filter(isLabel);

/** Characters that `\s` matches, the two that also do not count for an account, and some that look empty. */
const NEAR_EMPTY = [" ", "\t", "\n", "\u00a0", "\u2028", "\u3000", "\ufeff", ".", "-"] as const;
const LOOKS_EMPTY = ["\u0085", "\u200b", "\u0000"] as const;
/** Any string; those with only characters that do not count are common. */
const anyTextArb = fc.oneof(
  fc.string({ unit: fc.constantFrom(...NEAR_EMPTY), maxLength: 5 }),
  fc.string({ unit: fc.constantFrom(...NEAR_EMPTY, ...LOOKS_EMPTY, "x"), maxLength: 5 }),
  fc.string({ unit: "binary", maxLength: 20 }),
);
const textArb = (field: TextField) =>
  fc
    .oneof(fc.constantFrom("EXAMPLE GROCER", " x ", "SYNTHETIC-PAYEE"), anyTextArb)
    .filter((s) => isText(field, s));

const matcherArb: fc.Arbitrary<Matcher> = fc
  .record(
    {
      account: fc.constantFrom(...ON_BUDGET),
      party_account: textArb("party_account"),
      party_name_contains: textArb("party_name_contains"),
      description_contains: textArb("description_contains"),
    },
    { requiredKeys: [] },
  )
  .filter((matcher) => TEXTS.some((field) => field in matcher));

/** A valid rule of `list`; its optional fields are absent, equal to their default or different from it. */
function ruleArb(list: ListName): fc.Arbitrary<Rule> {
  const required = {
    id: idArb(list),
    label: labelArb,
    match: fc.array(matcherArb, { minLength: 1, maxLength: 3 }),
  };
  const requiredKeys = ["id", "label", "match"] as const;
  if (list === "categories") return fc.record(required);
  const monthly = fc.constantFrom("average" as const, "newest" as const);
  if (list === "fixed_costs")
    return fc.record({ ...required, monthly }, { requiredKeys: [...requiredKeys] });
  const special_months = fc.constantFrom("leave-out" as const, "count" as const);
  return fc.record({ ...required, monthly, special_months }, { requiredKeys: [...requiredKeys] });
}

const rulesArb = (list: ListName) =>
  fc.uniqueArray(ruleArb(list), { selector: ({ id }) => id, maxLength: 4 });

/** A valid section; a list can be absent, empty or have up to four rules. */
const sectionArb: fc.Arbitrary<Section> = fc
  .record(
    {
      from: dateArb,
      incomes: rulesArb("incomes"),
      fixed_costs: rulesArb("fixed_costs"),
      categories: rulesArb("categories"),
    },
    { requiredKeys: ["from"] },
  )
  .map((section) => structuredClone(section)); // plain objects, so toStrictEqual can compare them

/** Something wrong to add to a valid section, and the issues that it gives there and nowhere else. */
type Fault = {
  readonly name: string;
  readonly apply: (section: Section) => Json;
  /** The issues, as foundIssues gives them (unsorted). */
  readonly issues: (section: Section) => string[];
};

const schemaIssue = (path: string) => `invalid-schema at ${SECTION}${path}`;

/** A fault that adds `rules` at the end of `list`; each issue is [index in `rules`, path in the rule, kind]. */
const addedRules = (
  name: string,
  list: ListName,
  rules: readonly Json[],
  issues: readonly (readonly [number, string, "invalid-schema" | "invalid-reference"])[],
): Fault => ({
  name,
  apply: (section) => ({ ...section, [list]: [...(section[list] ?? []), ...rules] }),
  issues: (section) =>
    issues.map(([i, path, kind]) => {
      const index = (section[list]?.length ?? 0) + i;
      return `${kind} at ${SECTION}.${list}[${String(index)}]${path}`;
    }),
});

/** An id that no generated rule has. */
const EXTRA_ID = `${"z".repeat(62)}-9`;

/** A valid rule to add to a list. */
const extraRule = (changes: { [key: string]: Json } = {}): Json => ({
  id: EXTRA_ID,
  label: "extra",
  match: [{ party_name_contains: "EXAMPLE EXTRA" }],
  ...changes,
});

function ruleFaults(list: ListName): Fault[] {
  const one = (name: string, rule: Json, ...paths: string[]) =>
    addedRules(
      name,
      list,
      [rule],
      paths.map((path) => [0, path, "invalid-schema"] as const),
    );
  const badReference = (name: string, account: string) =>
    addedRules(
      name,
      list,
      [extraRule({ match: [{ party_name_contains: "x", account }] })],
      [[0, ".match[0].account", "invalid-reference"]],
    );
  return [
    one("rule null", null, ""),
    one("rule {}", {}, ".id", ".label", ".match"),
    one("rule id", extraRule({ id: "Cat" }), ".id"),
    one("rule label", extraRule({ label: "" }), ".label"),
    one("rule note", extraRule({ note: "synthetic" }), ".note"),
    // In a category the key itself is wrong, elsewhere its value; the path is the same.
    one("rule monthly", extraRule({ monthly: "median" }), ".monthly"),
    one("no matcher", extraRule({ match: [] }), ".match"),
    one("matcher null", extraRule({ match: [null] }), ".match[0]"),
    one("no text", extraRule({ match: [{ account: "acc-001" }] }), ".match[0]"),
    one("empty text", extraRule({ match: [{ party_account: "-" }] }), ".match[0].party_account"),
    badReference("no such account", "acc-999"),
    badReference("account off budget", "acc-002"),
    addedRules("repeated id", list, [extraRule(), extraRule()], [[1, ".id", "invalid-schema"]]),
  ];
}

const FAULTS: readonly Fault[] = [
  ...([null, [], "x", 3, true] satisfies Json[]).map(
    (value): Fault => ({
      name: "section",
      apply: () => value,
      issues: () => [schemaIssue("")],
    }),
  ),
  {
    name: "no from",
    apply: (section) => deleteAt(structuredClone<Json>(section), "from"),
    issues: () => [schemaIssue(".from")],
  },
  {
    name: "section note",
    apply: (section) => ({ ...section, note: "synthetic" }),
    issues: () => [schemaIssue(".note")],
  },
  ...LISTS.flatMap((list): Fault[] => [
    {
      name: "list null",
      apply: (section) => ({ ...section, [list]: null }),
      issues: () => [schemaIssue(`.${list}`)],
    },
    ...ruleFaults(list),
  ]),
];
const faultArb = fc.constantFrom(...FAULTS);

// ---- Building and reading configs ----

/** The base config with one more account on budget, and with the given section, or none. */
function configWith(section: Json | undefined, withPlannerWeb = true) {
  const c = baseWithoutSection();
  setAt(c, "accounts[2]", {
    id: "acc-003",
    bank: "bank-a",
    nickname: "second on budget",
    kind: "savings",
    on_budget: true,
  });
  if (!withPlannerWeb) deleteAt(c, "planner_web");
  if (section !== undefined) setAt(c, SECTION, structuredClone(section));
  return c;
}
const parse = (config: Json): ConfigResult<InstanceConfig> =>
  parseConfig(config, "/synthetic/instance.json");
const parseSection = (section: Json | undefined, withPlannerWeb = true) =>
  parse(configWith(section, withPlannerWeb));

/** What config returns for a valid section: the same, with only the defaults of the SPEC added. */
const returnedFor = ({ from, incomes, fixed_costs, categories }: Section) => ({
  from,
  incomes: (incomes ?? []).map((rule) => ({
    ...rule,
    monthly: rule.monthly ?? "average",
    special_months: rule.special_months ?? "leave-out",
  })),
  fixed_costs: (fixed_costs ?? []).map((rule) => ({
    ...rule,
    monthly: rule.monthly ?? "average",
  })),
  categories: categories ?? [],
});

/** The returned section; the config must load and have one. */
function sectionOf(config: InstanceConfig) {
  const section = config.planner_baseline;
  if (section === undefined) throw new Error("expected the returned config to have the section");
  return section;
}

/** A property must not pass because one kind of case never occurred. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

// ---- Invariants ----

describe("BL12 property: in every ok config the section is absent, or complete and valid", () => {
  /** The section absent, valid or with one fault. */
  const mixedArb = fc.oneof(
    { weight: 1, arbitrary: fc.constant(undefined) },
    { weight: 3, arbitrary: sectionArb.map((section): Json => section) },
    {
      weight: 2,
      arbitrary: fc.tuple(sectionArb, faultArb).map(([section, fault]) => fault.apply(section)),
    },
  );

  it(
    "planner and reconcile are present, and from, ids, matchers, texts and accounts meet their rules",
    () => {
      const seen = {
        absent: 0,
        rejected: 0,
        noRules: 0,
        incomes: 0,
        fixed_costs: 0,
        categories: 0,
      };
      fc.assert(
        fc.property(mixedArb, fc.boolean(), (input, withPlannerWeb) => {
          const result = parseSection(input, withPlannerWeb);
          if (!result.ok) {
            seen.rejected += 1;
            return;
          }
          const config = result.value;
          if (!(SECTION in config)) {
            seen.absent += 1;
            return;
          }
          expect(config.planner).toBeDefined();
          expect(config.reconcile).toBeDefined();
          const section = sectionOf(config);
          expect(Object.keys(section).sort()).toEqual([...LISTS, "from"].sort());
          expect(section.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(Number.isInteger(dayOf(section.from)), section.from).toBe(true);
          if (LISTS.every((list) => section[list].length === 0)) seen.noRules += 1;
          const onBudget = config.accounts.filter((a) => a.on_budget).map((a) => a.id);
          for (const list of LISTS) {
            const rules = section[list];
            if (rules.length > 0) seen[list] += 1;
            const ids = rules.map(({ id }) => id);
            expect(new Set(ids).size).toBe(ids.length);
            for (const { id, match } of rules) {
              expect(isRuleId(list, id), id).toBe(true);
              expect(match.length).toBeGreaterThan(0);
              for (const matcher of match) {
                expect(TEXTS.some((field) => field in matcher)).toBe(true);
                if (matcher.account !== undefined) expect(onBudget).toContain(matcher.account);
              }
            }
          }
        }),
      );
      expectAllSeen(seen);
    },
    SLOW_TEST_MS,
  );

  it("each fault added to a valid section gives exactly its own issues", () => {
    const seen = Object.fromEntries(FAULTS.map(({ name }) => [name, 0]));
    fc.assert(
      fc.property(sectionArb, (section) => {
        for (const fault of FAULTS) {
          seen[fault.name] = (seen[fault.name] ?? 0) + 1;
          const found = foundIssues(parseSection(fault.apply(section)));
          expect(found, fault.name).toEqual(fault.issues(section).sort());
        }
      }),
      { numRuns: 30 }, // every run tries every fault
    );
    expectAllSeen(seen);
  }, 60_000);
});

describe("BL12 property: the section is returned as written, with only the defaults added", () => {
  it(
    "the returned section equals the input, in the same order, with the defaults",
    () => {
      const seen = { listAbsent: 0, listEmpty: 0, severalRules: 0, severalMatchers: 0 };
      const fields = {
        account: 0,
        party_account: 0,
        party_name_contains: 0,
        description_contains: 0,
      };
      fc.assert(
        fc.property(sectionArb, (section) => {
          for (const list of LISTS) {
            const rules = section[list];
            if (rules === undefined) seen.listAbsent += 1;
            else if (rules.length === 0) seen.listEmpty += 1;
            else if (rules.length > 1) seen.severalRules += 1;
            for (const { match } of rules ?? []) {
              if (match.length > 1) seen.severalMatchers += 1;
              for (const matcher of match)
                for (const field of ["account", ...TEXTS] as const)
                  if (field in matcher) fields[field] += 1;
            }
          }
          const config = valueOf(parseSection(section));
          expect(config.planner_baseline).toStrictEqual(returnedFor(section));
        }),
      );
      expectAllSeen({ ...seen, ...fields });
    },
    SLOW_TEST_MS,
  );

  it(
    "removing a field whose value is its default changes nothing in the returned config",
    () => {
      const seen = { emptyList: 0, monthly: 0, special_months: 0 };
      fc.assert(
        fc.property(sectionArb, (section) => {
          const before = valueOf(parseSection(section));
          const expectSameWithout = (path: string) => {
            const input = deleteAt(configWith(section), `${SECTION}.${path}`);
            expect(valueOf(parse(input)), path).toStrictEqual(before);
          };
          for (const list of LISTS) {
            if (section[list]?.length === 0) {
              seen.emptyList += 1;
              expectSameWithout(list);
            }
            section[list]?.forEach(({ monthly, special_months }, i) => {
              if (monthly === "average") {
                seen.monthly += 1;
                expectSameWithout(`${list}[${String(i)}].monthly`);
              }
              if (special_months === "leave-out") {
                seen.special_months += 1;
                expectSameWithout(`${list}[${String(i)}].special_months`);
              }
            });
          }
        }),
      );
      expectAllSeen(seen);
    },
    SLOW_TEST_MS,
  );
});

describe("BL12 property: the section and the sections it needs", () => {
  it(
    "removing planner_baseline from a valid config keeps it valid and changes nothing else",
    () => {
      fc.assert(
        fc.property(sectionArb, fc.boolean(), (section, withPlannerWeb) => {
          const before = valueOf(parseSection(section, withPlannerWeb));
          const after = valueOf(parseSection(undefined, withPlannerWeb));
          expect(SECTION in after).toBe(false);
          expect(before).toStrictEqual({ ...after, [SECTION]: returnedFor(section) });
        }),
      );
    },
    SLOW_TEST_MS,
  );

  it(
    "removing planner, with and without planner_web, or reconcile gives exactly one issue, at that section",
    () => {
      fc.assert(
        fc.property(sectionArb, (section) => {
          for (const withPlannerWeb of [true, false]) {
            expect(foundIssues(parseSection(section, withPlannerWeb))).toEqual([]);
            for (const needed of ["planner", "reconcile"]) {
              const input = deleteAt(configWith(section, withPlannerWeb), needed);
              expect(foundIssues(parse(input))).toEqual([`invalid-schema at ${needed}`]);
            }
          }
        }),
      );
    },
    SLOW_TEST_MS,
  );
});

describe("BL12 property: repeated ids", () => {
  for (const list of LISTS) {
    it(`${list}: one issue for each rule whose id an earlier rule has, so rules minus different ids`, () => {
      const seen = { noRules: 0, allDifferent: 0, oneRepeat: 0, moreRepeats: 0 };
      const idsArb: fc.Arbitrary<string[]> = fc.oneof(
        fc.array(fc.constantFrom("same", "a", "0"), { maxLength: 6 }),
        fc.array(idArb(list), { maxLength: 6 }),
        fc.uniqueArray(idArb(list), { maxLength: 6 }),
      );
      fc.assert(
        fc.property(sectionArb, idsArb, (section, ids) => {
          const rules = ids.map(
            (id): Rule => ({
              id,
              label: "example",
              match: [{ party_name_contains: "EXAMPLE NAME" }],
            }),
          );
          const repeats = ids.flatMap((id, i) => (ids.indexOf(id) < i ? [i] : []));
          expect(repeats).toHaveLength(ids.length - new Set(ids).size);
          if (ids.length === 0) seen.noRules += 1;
          else if (repeats.length === 0) seen.allDifferent += 1;
          else if (repeats.length === 1) seen.oneRepeat += 1;
          else seen.moreRepeats += 1;
          expect(foundIssues(parseSection({ ...section, [list]: rules }))).toEqual(
            repeats.map((i) => schemaIssue(`.${list}[${String(i)}].id`)).sort(),
          );
        }),
      );
      expectAllSeen(seen);
    }, 60_000);
  }
});

describe("BL12 property: any string as a text of a rule", () => {
  /** A valid section with a rule at the start of `list` that has the given fields. */
  const withFirstRule = (section: Section, list: ListName, changes: Partial<Rule>): Section => {
    const first: Rule = {
      id: EXTRA_ID,
      label: "extra",
      match: [{ party_name_contains: "EXAMPLE EXTRA" }],
      ...changes,
    };
    return { ...section, [list]: [first, ...(section[list] ?? [])] };
  };

  for (const field of TEXTS) {
    const counted =
      field === "party_account" ? "other than white space, . and -" : "other than white space";
    it(`${field}: valid exactly when it has a character ${counted}, else one issue at the text`, () => {
      const seen = { valid: 0, empty: 0, onlyWhiteSpace: 0, withDotOrHyphen: 0 };
      fc.assert(
        fc.property(sectionArb, fc.constantFrom(...LISTS), anyTextArb, (section, list, s) => {
          if (s === "") seen.empty += 1;
          else if (!/\S/.test(s)) seen.onlyWhiteSpace += 1;
          else if (!/[^\s.-]/.test(s)) seen.withDotOrHyphen += 1;
          else seen.valid += 1;
          const input = withFirstRule(section, list, { match: [{ [field]: s }] });
          expect(foundIssues(parseSection(input))).toEqual(
            isText(field, s) ? [] : [schemaIssue(`.${list}[0].match[0].${field}`)],
          );
        }),
      );
      expectAllSeen(seen);
    }, 60_000);
  }

  it("label: valid exactly when its length is from 1 to 100, else one issue at the label", () => {
    const seen = { empty: 0, valid: 0, exactly100: 0, exactly101: 0, longer: 0 };
    const anyLabelArb = fc.oneof(
      fc.constant(""),
      fc.constantFrom(99, 100, 101).map((length) => "x".repeat(length)),
      fc.constantFrom(49, 50, 51).map((count) => "😀".repeat(count)),
      fc.string({ unit: "binary", maxLength: 200 }),
      fc.string({ unit: "binary", minLength: 90, maxLength: 110 }),
    );
    fc.assert(
      fc.property(sectionArb, fc.constantFrom(...LISTS), anyLabelArb, (section, list, label) => {
        if (label === "") seen.empty += 1;
        else if (label.length < 100) seen.valid += 1;
        else if (label.length === 100) seen.exactly100 += 1;
        else if (label.length === 101) seen.exactly101 += 1;
        else seen.longer += 1;
        expect(foundIssues(parseSection(withFirstRule(section, list, { label })))).toEqual(
          isLabel(label) ? [] : [schemaIssue(`.${list}[0].label`)],
        );
      }),
    );
    expectAllSeen(seen);
  }, 60_000);
});

describe("BL12 property: the order of the input is kept", () => {
  it(
    "reversing the rules of a list, or the matchers of a rule, only reverses them in the returned config",
    () => {
      const seen = { rules: 0, matchers: 0 };
      fc.assert(
        fc.property(sectionArb, (section) => {
          const config = valueOf(parseSection(section));
          const returned = sectionOf(config);
          for (const list of LISTS) {
            const rules = section[list] ?? [];
            if (rules.length > 1) {
              seen.rules += 1;
              const reversed = parseSection({ ...section, [list]: rules.toReversed() });
              expect(valueOf(reversed)).toStrictEqual({
                ...config,
                [SECTION]: { ...returned, [list]: returned[list].toReversed() },
              });
            }
            const i = rules.findIndex(({ match }) => match.length > 1);
            if (i !== -1) {
              seen.matchers += 1;
              const flip = <T extends { readonly match: readonly unknown[] }>(all: readonly T[]) =>
                all.map((r, k) => (k === i ? { ...r, match: r.match.toReversed() } : r));
              const reversed = parseSection({ ...section, [list]: flip(rules) });
              expect(valueOf(reversed)).toStrictEqual({
                ...config,
                [SECTION]: {
                  ...returned,
                  [list]: flip<(typeof returned)[ListName][number]>(returned[list]),
                },
              });
            }
          }
        }),
      );
      expectAllSeen(seen);
    },
    SLOW_TEST_MS,
  );
});

describe("BL12 property: from is not compared with other dates, nor a rule with loans[].detection", () => {
  /** One change to a value that is valid by its own rule; it applies to the section or to the rest. */
  type Change = {
    readonly name: "from" | "otherDate" | "ruleToLoan" | "loanToRule";
    readonly section?: (section: Section) => Section;
    readonly rest?: readonly (readonly [path: string, value: Json])[];
  };
  const DATE_PATHS = [
    "loans[0].start_date",
    "accounts[0].actual.start_date",
    "accounts[0].balance_check_from",
  ] as const;
  const LOAN_PAYEE = { party_account: "SYNTHETIC-PAYEE" }; // loans[1].detection of the fixture
  const LOAN_NAME = { party_name_contains: "EXAMPLE LENDER" }; // loans[0].detection of the fixture

  /** Dates equal to `from` and texts equal to those of a rule are common; by chance they are rare. */
  const changeArb = (section: Section): fc.Arbitrary<Change> => {
    const matchers = LISTS.flatMap((list) => section[list] ?? []).flatMap(({ match }) => match);
    const texts = matchers.flatMap((m) => TEXTS.flatMap((field) => m[field] ?? []));
    const payeeArb = fc.constantFrom("EXAMPLE PAYEE", ...texts);
    return fc.oneof(
      fc
        .oneof(fc.constantFrom("2026-01-01", "2026-03-01"), dateArb) // the first two are in the fixture
        .map((from): Change => ({ name: "from", section: (s) => ({ ...s, from }) })),
      fc
        .tuple(fc.constantFrom(...DATE_PATHS), fc.oneof(fc.constant(section.from), dateArb))
        .map((edit): Change => ({ name: "otherDate", rest: [edit] })),
      fc.tuple(fc.constantFrom(...LISTS), fc.constantFrom(LOAN_PAYEE, LOAN_NAME)).map(
        ([list, matcher]): Change => ({
          name: "ruleToLoan",
          section: (s) => ({
            ...s,
            [list]: (s[list] ?? []).map((rule) => ({ ...rule, match: [matcher] })),
          }),
        }),
      ),
      fc
        .tuple(
          fc.constantFrom("payee_account", "kid", "payee_name_contains"),
          payeeArb,
          fc.constantFrom("acc-001", "acc-002", "acc-003"),
        )
        .map(
          ([field, text, from_account]): Change => ({
            name: "loanToRule",
            rest: [["loans[1].detection", { from_account, [field]: text }]],
          }),
        ),
    );
  };

  const caseArb = sectionArb.chain((section) =>
    fc.record({
      section: fc.constant(section),
      fault: fc.option(
        // These faults replace the section or `from`, so a changed `from` would not be in the input.
        faultArb.filter(({ name }) => name !== "section" && name !== "no from"),
        { nil: undefined },
      ),
      change: changeArb(section),
    }),
  );

  it(
    "one such change adds or removes no issue",
    () => {
      const seen = { from: 0, otherDate: 0, ruleToLoan: 0, loanToRule: 0, valid: 0, withFault: 0 };
      fc.assert(
        fc.property(caseArb, ({ section, fault, change }) => {
          seen[change.name] += 1;
          seen[fault === undefined ? "valid" : "withFault"] += 1;
          const issues = fault?.issues(section).sort() ?? [];
          const input = (s: Section) => configWith(fault === undefined ? s : fault.apply(s));
          expect(foundIssues(parse(input(section)))).toEqual(issues);
          const changed = input(change.section?.(section) ?? section);
          for (const [path, value] of change.rest ?? []) setAt(changed, path, value);
          expect(foundIssues(parse(changed))).toEqual(issues);
        }),
      );
      expectAllSeen(seen);
    },
    SLOW_TEST_MS,
  );
});
