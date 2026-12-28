// T138 investments: wrong arguments, and arguments that are not changed (src/investments/SPEC.md § Entries: Thrown
// errors; acceptance criterion IV11). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  cast,
  counted,
  countedOf,
  fund,
  IO,
  movement,
  noFund,
  noMovement,
  noOpening,
  opening,
  stored,
  TODAY,
  value,
} from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import type { InvestmentDraft, Investments } from "./index.js";
import { createInvestmentDocument, investmentOverview, readInvestments } from "./index.js";

const CURRENT: Investments = deepFreeze({ funds: [counted("A"), counted("B")] });

/** Values that no message may hold; each stands in an argument below. */
const PRIVATE = ["secret", "987654", "2031"] as const;

/** `run` throws a TypeError whose message holds none of the private values. */
function expectTypeError(run: () => unknown): void {
  let thrown: unknown = null;
  try {
    run();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TypeError);
  const { message } = thrown as TypeError;
  for (const text of PRIVATE) expect(message.toLowerCase()).not.toContain(text);
}

const DRAFTS: readonly (readonly [string, InvestmentDraft])[] = [
  ["a fund", fund("A", "secret name", "secret group")],
  ["null for a fund", noFund("A")],
  ["an opening", opening("A", "2029-12-31", 987_654)],
  ["null for an opening", noOpening("A")],
  ["a movement", movement("secret-1", "purchase", "A", "01-10", 987_654)],
  ["null for a movement", noMovement("secret-1")],
  ["a value", value("A", "01-31", 987_654)],
  ["null for a value", value("A", "01-31", null)],
];

describe("IV11 a wrong argument is a TypeError with a message that holds none of the values", () => {
  it.each(DRAFTS)("today is not a valid calendar date, for %s", (_name, draft) => {
    expect(createInvestmentDocument(draft, CURRENT, TODAY)).toMatchObject({ ok: true });
    for (const today of [
      "2031-02-29",
      "2031-6-30",
      "2031-06-31",
      "2031-06-30T00:00:00Z",
      "secret",
      "",
      cast(undefined),
      cast(null),
      cast(20_310_630),
      cast(["2031-06-30"]),
    ])
      expectTypeError(() => createInvestmentDocument(draft, CURRENT, today));
  });

  it("today is checked before the entry rules", () => {
    const drafts = [
      fund("A", ""),
      { ...value("A", "01-31", 1), fundId: "Fund A" },
      value("C", "01-31", 1),
    ];
    for (const draft of drafts) {
      expect(createInvestmentDocument(draft, CURRENT, TODAY)).toMatchObject({ ok: false });
      expectTypeError(() => createInvestmentDocument(draft, CURRENT, "2031-02-29"));
    }
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["a text", "secret"],
    ["a number", 987_654],
    ["an object without a length", { secret: 987_654 }],
    ["one document instead of a list", stored(fund("A", "secret name"))],
    ["an object with a length", { length: 0 }],
    ["a Set", new Set([stored(fund("A", "secret name"))])],
  ])("documents is not an array: %s", (_name, documents) => {
    expectTypeError(() => readInvestments(cast(documents)));
  });

  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["a text", "secret"],
    ["a number", 987_654],
    ["an empty array", []],
    ["an array with the keys of a draft", Object.assign([], fund("C", "secret name"))],
    ["an object without a kind", { fundId: "secret", fund: null }],
    ["another kind", { kind: "secret", fundId: "secret", secret: null }],
    ["a kind that every object has as a key", { kind: "toString", fundId: "secret" }],
    ["a kind that is no text", { kind: ["fund"], fundId: "secret", fund: null }],
  ])("draft is not an object with one of the four kinds: %s", (_name, draft) => {
    expectTypeError(() => createInvestmentDocument(cast(draft), CURRENT, TODAY));
  });

  it.each(["fund", "opening", "movement"] as const)(
    "%s is missing, or neither null nor an object",
    (kind) => {
      // The id is not valid either: the content is checked before the entry rules.
      for (const ids of [
        { fundId: "fund-a", movementId: "secret-1" },
        { fundId: "Secret", movementId: "Secret" },
      ]) {
        expectTypeError(() => createInvestmentDocument(cast({ kind, ...ids }), CURRENT, TODAY));
        for (const content of [undefined, "secret", 987_654, true, [], ["secret"]])
          expectTypeError(() =>
            createInvestmentDocument(cast({ kind, ...ids, [kind]: content }), CURRENT, TODAY),
          );
      }
    },
  );

  it("the content of another kind is not looked at", () => {
    const draft = cast({ ...noFund("A"), opening: "secret", movement: 987_654 });
    expect(createInvestmentDocument(draft, CURRENT, TODAY)).toStrictEqual({
      ok: true,
      value: stored(noFund("A")),
    });
  });
});

describe("IV11 no function changes an argument, and all accept frozen ones", () => {
  it.each(DRAFTS)("createInvestmentDocument with %s", (_name, draft) => {
    const args = (): [InvestmentDraft, Investments] => [
      structuredClone(draft),
      structuredClone(CURRENT),
    ];
    const [plainDraft, plainCurrent] = args();
    const plain = createInvestmentDocument(plainDraft, plainCurrent, TODAY);
    expect([plainDraft, plainCurrent]).toStrictEqual(args());
    const [frozenDraft, frozenCurrent] = deepFreeze(args());
    expect(createInvestmentDocument(frozenDraft, frozenCurrent, TODAY)).toStrictEqual(plain);
    expect(plain).toStrictEqual({ ok: true, value: stored(draft) });
  });

  // In both lists the days, the movements and the values are not in the order of the result.
  const DOCUMENTS = [
    fund("B"),
    fund("A"),
    ...[...IO.IO6.entries("A"), ...IO.IO8.entries("B")].reverse(),
  ].map(stored);

  it("readInvestments", () => {
    const documents = structuredClone(DOCUMENTS);
    const plain = readInvestments(documents);
    expect(documents).toStrictEqual(DOCUMENTS);
    expect(plain).toMatchObject({ ok: true });
    expect(readInvestments(deepFreeze(documents))).toStrictEqual(plain);
  });

  it("investmentOverview", () => {
    const frozen = countedOf([
      fund("B"),
      ...IO.IO3.entries("B"),
      fund("A"),
      ...IO.IO8.entries("A"),
    ]);
    const investments = structuredClone(frozen);
    const plain = investmentOverview(investments);
    expect(investments).toStrictEqual(frozen);
    expect(investmentOverview(frozen)).toStrictEqual(plain);
  });
});
