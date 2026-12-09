// T002 facts: fact validation rules of parseFacts (src/facts/SPEC.md § Fact schema › Fact validation
// rules; Acceptance criteria AC3–AC9 of Facts (T002); synthetic series example).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docOf,
  expectIssueAt,
  expectIssueWithin,
  fact,
  factsDoc,
  issuesOf,
  unknownFact,
  valueOf,
} from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
import { allFacts, parseFacts } from "./index.js";

const FILE = "/synthetic/facts.json";
const parse = (doc: unknown) => parseFacts(doc, FILE);

/** parseFacts on a document holding only `facts`. */
const parseOnly = (...facts: JsonObject[]) => parse(docOf(facts));

/** parseFacts on a document holding one valid fact with `over` applied. */
const parseOne = (over: JsonObject) => parseOnly(fact("example.one", over));

describe("baseline", () => {
  it("the synthetic facts document is accepted", () => {
    expect(parse(factsDoc()).ok).toBe(true);
  });

  it("a document with an empty facts list is accepted", () => {
    expect(parse(docOf([])).ok).toBe(true);
  });

  it("issues carry the file name passed to parseFacts", () => {
    for (const issue of issuesOf(parseOne({ unit: "furlongs" }))) expect(issue.file).toBe(FILE);
  });

  it("top-level _comment and _synthetic are accepted, and both may be absent", () => {
    expect(parse({ _comment: "synthetic", _synthetic: true, facts: [] }).ok).toBe(true);
    expect(parse({ facts: [] }).ok).toBe(true);
  });
});

describe("AC3: a facts document with several problems returns all of them, each with its path", () => {
  it("problems in three different facts → three issues at their paths", () => {
    const result = parseOnly(
      fact("example.a", { unit: "furlongs" }),
      fact("example.b", { label: "X" }),
      fact("example.c", { status: "draft" }),
    );
    expect(issuesOf(result).length).toBeGreaterThanOrEqual(3);
    expectIssueAt(result, "invalid-schema", "facts[0].unit");
    expectIssueAt(result, "invalid-schema", "facts[1].label");
    expectIssueAt(result, "invalid-schema", "facts[2].status");
  });

  it("two field problems in one fact are both reported", () => {
    const result = parseOne({ unit: "furlongs", checked_on: "2030-02-30" });
    expectIssueAt(result, "invalid-schema", "facts[0].unit");
    expectIssueAt(result, "invalid-schema", "facts[0].checked_on");
  });

  it("a field problem and a cross-field problem in one fact are both reported", () => {
    const result = parseOne({ next_check: "not-a-date", applies_to: "2030-12-31" });
    expectIssueAt(result, "invalid-schema", "facts[0].next_check");
    expectIssueWithin(result, "invalid-schema", "facts[0]");
    expect(
      issuesOf(result).filter((i) => i.path.startsWith("facts[0]")).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it("a top-level problem and a fact problem are both reported", () => {
    const doc = docOf([fact("example.a", { unit: "furlongs" })]);
    doc.extra = "synthetic";
    const result = parse(doc);
    expectIssueAt(result, "invalid-schema", "extra");
    expectIssueAt(result, "invalid-schema", "facts[0].unit");
  });
});

describe("AC4: unknown keys, missing keys, ids, and closed lists", () => {
  it("an unknown top-level key → invalid-schema at that key", () => {
    const doc = factsDoc();
    doc.extra = "synthetic";
    expectIssueAt(parse(doc), "invalid-schema", "extra");
  });

  it("an unknown fact key → invalid-schema at facts[0].<key>", () => {
    expectIssueAt(parseOne({ colour: "blue" }), "invalid-schema", "facts[0].colour");
  });

  it("an unknown source key → invalid-schema at facts[0].source.<key>", () => {
    const f = fact("example.one");
    setAt(f, "source.extra", "synthetic");
    expectIssueAt(parseOnly(f), "invalid-schema", "facts[0].source.extra");
  });

  it("_comment and _synthetic inside a fact are rejected", () => {
    expectIssueAt(parseOne({ _comment: "synthetic" }), "invalid-schema", "facts[0]._comment");
    expectIssueAt(parseOne({ _synthetic: true }), "invalid-schema", "facts[0]._synthetic");
  });

  it("a missing facts list is rejected", () => {
    expectIssueAt(parse({ _synthetic: true }), "invalid-schema", "facts");
  });

  const keys = [
    "id",
    "value",
    "unit",
    "applies_from",
    "applies_to",
    "status",
    "label",
    "source",
    "checked_on",
    "next_check",
    "trigger",
    "notes",
  ];
  for (const key of keys) {
    it(`a missing fact key ${key} is rejected (all twelve keys must be present)`, () => {
      expectIssueAt(
        parseOnly(deleteAt(fact("example.one"), key)),
        "invalid-schema",
        `facts[0].${key}`,
      );
    });
  }

  for (const key of ["title", "url", "publisher", "published"]) {
    it(`a missing source key ${key} is rejected`, () => {
      expectIssueAt(
        parseOnly(deleteAt(fact("example.one"), `source.${key}`)),
        "invalid-schema",
        `facts[0].source.${key}`,
      );
    });
  }

  it("a duplicate id is rejected", () => {
    expectIssueWithin(
      parseOnly(fact("example.one"), fact("example.one")),
      "invalid-schema",
      "facts",
    );
  });

  for (const id of [
    "Example.one",
    "1example",
    "example..one",
    "example.",
    ".example",
    "example one",
    "example.-one",
    "example.One",
    "",
    "_example",
  ]) {
    it(`id ${JSON.stringify(id)} (not the id pattern) → invalid-schema at facts[0].id`, () => {
      expectIssueAt(parseOnly(fact(id)), "invalid-schema", "facts[0].id");
    });
  }

  for (const id of [
    "example",
    "example_2.rate_x",
    "example.2026-11",
    "a.b.c-d_e",
    "tax.2027.vote_date",
  ]) {
    it(`id ${JSON.stringify(id)} matches the id pattern and is accepted`, () => {
      expect(parseOnly(fact(id)).ok).toBe(true);
    });
  }

  for (const unit of ["furlongs", "NOK_per_km", "Percent", ""]) {
    it(`unit ${JSON.stringify(unit)} → invalid-schema at facts[0].unit`, () => {
      expectIssueAt(parseOne({ unit }), "invalid-schema", "facts[0].unit");
    });
  }

  for (const label of ["X", "v", "", "??"]) {
    it(`label ${JSON.stringify(label)} → invalid-schema at facts[0].label`, () => {
      expectIssueAt(parseOne({ label }), "invalid-schema", "facts[0].label");
    });
  }

  for (const status of ["draft", "Current", ""]) {
    it(`status ${JSON.stringify(status)} → invalid-schema at facts[0].status`, () => {
      expectIssueAt(parseOne({ status }), "invalid-schema", "facts[0].status");
    });
  }

  it("value given as a JSON number is rejected", () => {
    expectIssueAt(parseOne({ value: 30 }), "invalid-schema", "facts[0].value");
  });

  it("notes given as null is rejected (a string is required)", () => {
    expectIssueAt(parseOne({ notes: null }), "invalid-schema", "facts[0].notes");
  });
});

describe("AC5: the unknown triple label ? ⇔ status unknown ⇔ value unknown", () => {
  it('label "?" with status current is rejected', () => {
    const f = unknownFact("example.open");
    f.status = "current";
    expectIssueWithin(parseOnly(f), "invalid-schema", "facts[0]");
  });

  it("status unknown with a real value is rejected", () => {
    const f = unknownFact("example.open");
    f.value = "some text";
    expectIssueWithin(parseOnly(f), "invalid-schema", "facts[0]");
  });

  it('value "unknown" with label V is rejected', () => {
    expectIssueWithin(
      parseOne({ value: "unknown", unit: "text", label: "V" }),
      "invalid-schema",
      "facts[0]",
    );
  });

  it('value "unknown" with status unknown but label L is rejected', () => {
    const f = unknownFact("example.open");
    f.label = "L";
    expectIssueWithin(parseOnly(f), "invalid-schema", "facts[0]");
  });

  it('label "?" with status unknown but a real value is rejected', () => {
    const f = unknownFact("example.open", "days");
    f.value = "30";
    expectIssueWithin(parseOnly(f), "invalid-schema", "facts[0]");
  });

  it("the full triple is accepted for every unit (unknown need not parse under the unit)", () => {
    const units = [
      "text",
      "account_number",
      "percent",
      "percent_per_year",
      "factor",
      "months",
      "days",
      "minutes",
      "fetches_per_day",
      "NOK",
      "boolean",
      "date",
    ];
    const result = parseOnly(
      ...units.map((u) => unknownFact(`example.open_${u.toLowerCase()}`, u)),
    );
    expect(allFacts(valueOf(result)).length).toBe(units.length);
  });
});

describe("AC6: a known value that does not parse under its unit is rejected at load", () => {
  const bad: [string, string][] = [
    ["percent", "4,5"], // SPEC example
    ["days", "1.5"], // SPEC example
    ["boolean", "yes"], // SPEC example
    ["date", "2026-02-30"], // SPEC example
    ["NOK", "10.001"], // SPEC example
    ["percent", ""],
    ["percent", "abc"],
    ["percent", "-"],
    ["percent", "4.5%"],
    ["percent_per_year", "4,707"],
    ["percent_per_year", "1e1"],
    ["factor", "1,5"],
    ["factor", "x"],
    ["months", "ten"],
    ["days", "-1"],
    ["days", ""],
    ["days", "30 days"],
    ["minutes", "abc"],
    ["minutes", "1e1"],
    ["days", "99999999999999999999"],
    ["NOK", "ten"],
    ["NOK", "10,50"],
    ["NOK", ""],
    ["boolean", "TRUE"],
    ["boolean", "1"],
    ["boolean", ""],
    ["date", "2026-2-3"],
    ["date", "2026-13-01"],
    ["date", "20260101"],
  ];
  for (const [unit, value] of bad) {
    it(`${unit} ${JSON.stringify(value)} is rejected`, () => {
      expectIssueWithin(parseOne({ unit, value }), "invalid-schema", "facts[0]");
    });
  }

  const good: [string, string][] = [
    ["percent", "4.5"],
    ["percent", "0"],
    ["percent_per_year", "4.707"],
    ["factor", "0.91"],
    ["months", "10.5"],
    ["days", "0"],
    ["days", "180"],
    ["minutes", "10"],
    ["fetches_per_day", "4"],
    ["NOK", "49.50"],
    ["NOK", "1000"],
    ["boolean", "true"],
    ["boolean", "false"],
    ["date", "2028-02-29"],
    ["text", ""],
    ["text", "any text at all"],
    ["account_number", "SYNTHETIC-ACCOUNT"],
  ];
  for (const [unit, value] of good) {
    it(`${unit} ${JSON.stringify(value)} is accepted`, () => {
      expect(parseOne({ unit, value }).ok).toBe(true);
    });
  }
});

describe("AC7: null source or checked_on is rejected unless the label is ?", () => {
  for (const label of ["V", "L", "U"]) {
    it(`label ${label} with source null is rejected`, () => {
      expectIssueWithin(parseOne({ label, source: null }), "invalid-schema", "facts[0]");
    });

    it(`label ${label} with checked_on null is rejected`, () => {
      expectIssueWithin(parseOne({ label, checked_on: null }), "invalid-schema", "facts[0]");
    });
  }

  it('label "?" with source and checked_on null is accepted', () => {
    expect(parseOnly(unknownFact("example.open")).ok).toBe(true);
  });

  it('label "?" with a source and checked_on is accepted too', () => {
    const f = unknownFact("example.open");
    f.source = fact("x").source as Json;
    f.checked_on = "2030-01-01";
    expect(parseOnly(f).ok).toBe(true);
  });

  it("invalid dates in checked_on, next_check and source.published are rejected", () => {
    expectIssueAt(parseOne({ checked_on: "2030-02-30" }), "invalid-schema", "facts[0].checked_on");
    expectIssueAt(parseOne({ next_check: "2030-1-1" }), "invalid-schema", "facts[0].next_check");
    const f = fact("example.one");
    setAt(f, "source.published", "yesterday");
    expectIssueAt(parseOnly(f), "invalid-schema", "facts[0].source.published");
  });
});

describe("AC8: applies_to needs applies_from, and applies_from ≤ applies_to", () => {
  it("applies_to without applies_from is rejected", () => {
    expectIssueWithin(parseOne({ applies_to: "2030-12-31" }), "invalid-schema", "facts[0]");
  });

  it("applies_from > applies_to is rejected", () => {
    expectIssueWithin(
      parseOne({ applies_from: "2030-07-01", applies_to: "2030-06-30" }),
      "invalid-schema",
      "facts[0]",
    );
  });

  it("applies_from = applies_to (a one-day period) is accepted", () => {
    expect(parseOne({ applies_from: "2030-07-01", applies_to: "2030-07-01" }).ok).toBe(true);
  });

  it("applies_from with applies_to null (open-ended) is accepted", () => {
    expect(parseOne({ applies_from: "2030-07-01", applies_to: null }).ok).toBe(true);
  });

  it("invalid dates in applies_from or applies_to are rejected", () => {
    expectIssueAt(
      parseOne({ applies_from: "2030-02-30" }),
      "invalid-schema",
      "facts[0].applies_from",
    );
    expectIssueAt(
      parseOne({ applies_from: "2030-01-01", applies_to: "2030-13-01" }),
      "invalid-schema",
      "facts[0].applies_to",
    );
  });
});

describe("AC9: dated series — no overlaps, one unit; adjacent periods are accepted", () => {
  const p = (
    id: string,
    from: string,
    to: string | null,
    unit = "percent_per_year",
    value = "4.0",
  ) => fact(`example.rate.${id}`, { unit, value, applies_from: from, applies_to: to });

  it("SPEC example: changing p2's applies_from to 2030-06-30 → load fails (overlap in example.rate)", () => {
    const doc = factsDoc();
    setAt(doc, "facts[1].applies_from", "2030-06-30");
    expect(parse(doc).ok).toBe(false);
  });

  it("adjacent periods (one ends the day before the next starts) are accepted", () => {
    expect(parseOnly(p("p1", "2030-01-01", "2030-06-30"), p("p2", "2030-07-01", null)).ok).toBe(
      true,
    );
  });

  it("adjacent periods across a month end in a leap year are accepted", () => {
    expect(
      parseOnly(p("p1", "2028-01-01", "2028-02-29"), p("p2", "2028-03-01", "2028-12-31")).ok,
    ).toBe(true);
  });

  it("periods with a gap between them are accepted", () => {
    expect(parseOnly(p("p1", "2030-01-01", "2030-03-31"), p("p2", "2030-06-01", null)).ok).toBe(
      true,
    );
  });

  it("periods sharing one day are rejected", () => {
    expect(
      parseOnly(p("p1", "2030-01-01", "2030-06-30"), p("p2", "2030-06-30", "2030-12-31")).ok,
    ).toBe(false);
  });

  it("a period inside another is rejected", () => {
    expect(
      parseOnly(p("p1", "2030-01-01", "2030-12-31"), p("p2", "2030-03-01", "2030-04-30")).ok,
    ).toBe(false);
  });

  it("an open-ended period followed by a later one is rejected", () => {
    expect(parseOnly(p("p1", "2030-01-01", null), p("p2", "2031-01-01", "2031-12-31")).ok).toBe(
      false,
    );
  });

  it("two open-ended periods are rejected", () => {
    expect(parseOnly(p("p1", "2030-01-01", null), p("p2", "2031-01-01", null)).ok).toBe(false);
  });

  it("overlap is detected whatever the file order", () => {
    expect(
      parseOnly(p("p2", "2030-06-30", "2030-12-31"), p("p1", "2030-01-01", "2030-06-30")).ok,
    ).toBe(false);
  });

  it("mixed units in one series are rejected", () => {
    const result = parseOnly(
      p("p1", "2030-01-01", "2030-06-30"),
      p("p2", "2030-07-01", null, "percent", "5.0"),
    );
    expect(result.ok).toBe(false);
  });

  it("dated facts in different series may overlap and differ in unit", () => {
    const result = parseOnly(
      fact("example.rate.p1", {
        unit: "percent_per_year",
        value: "4.0",
        applies_from: "2030-01-01",
        applies_to: null,
      }),
      fact("example.factor.p1", {
        unit: "factor",
        value: "1.5",
        applies_from: "2030-01-01",
        applies_to: null,
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("undated facts sharing the series prefix are not part of the series (other unit, no period)", () => {
    const result = parseOnly(
      p("p1", "2030-01-01", null),
      fact("example.rate.note", { unit: "text", value: "how the rate is set" }),
    );
    expect(result.ok).toBe(true);
  });
});
