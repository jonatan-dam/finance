// T108 alerts: importAlerts (src/alerts/SPEC.md § Import that fails or stops; acceptance criteria IA1 to IA8 and IA10 and
// the examples I1 to I24 and Q1 to Q6). All data is synthetic.
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  FIRST_MS,
  failed,
  LAST_MS,
  later,
  messageOf,
  TEXT,
} from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { importSpecifiers, moduleSources } from "../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  CONSENT_END,
  FIRST_DAY,
  IMPORT_EXAMPLES,
  IMPORT_RULES,
  imported,
  LAST_DAY,
  NEVER_TRIED,
  NOW,
  neverImported,
  type Outcome,
  RUN_EXAMPLES,
  resultOf,
  STOPPED_TEXT,
  STORED_INVALID,
  shift,
  stoppedKey,
  TODAY,
} from "../../tests/helpers/import-alerts.js";
import type { ImportProgress } from "./index.js";
import { balanceAlerts, importAlerts, planAlerts } from "./index.js";

const NOTHING = resultOf();

/** Each kind of progress on each side of its rule, with the result at `NOW` when the consent has not ended. */
const KINDS: readonly {
  readonly about: string;
  readonly progress: ImportProgress;
  readonly outcome: Outcome;
}[] = [
  { about: "imported today", progress: imported(TODAY), outcome: "over" },
  { about: "imported too long ago", progress: imported("2026-01-01"), outcome: "due" },
  { about: "imported far after today", progress: imported("2027-01-01"), outcome: "due" },
  { about: "tried on one day", progress: neverImported(TODAY, false), outcome: "none" },
  { about: "tried on two days", progress: neverImported(TODAY, true), outcome: "due" },
  { about: "tried too long ago", progress: neverImported("2026-01-01", false), outcome: "due" },
  { about: "tried far after today", progress: neverImported("2027-01-01", false), outcome: "due" },
  { about: "never tried", progress: NEVER_TRIED, outcome: "due" },
  { about: "state not valid", progress: STORED_INVALID, outcome: "due" },
];

/** Every progress that gives the alert at `NOW`: all causes of the one condition. */
const CAUSES = KINDS.filter(({ outcome }) => outcome === "due").map(({ progress }) => progress);

describe("IA10 the import examples of the SPEC", () => {
  it("the fixture holds I1 to I24 and Q1 to Q6", () => {
    const numbers = (examples: readonly { readonly name: string }[]) =>
      examples.map(({ name }) => name.split(" ")[0]);
    const upTo = (letter: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${letter}${String(i + 1)}`);
    expect(numbers(IMPORT_EXAMPLES)).toEqual(upTo("I", 24));
    expect(numbers(RUN_EXAMPLES)).toEqual(upTo("Q", 6));
    for (const { name, accounts, rules, now, expected } of IMPORT_EXAMPLES)
      expect(importAlerts(accounts, rules, now), name).toStrictEqual(expected);
  });

  it.each(IMPORT_EXAMPLES)("$name", ({ accounts, rules, now, expected }) => {
    expect(importAlerts(accounts, rules, now)).toStrictEqual(expected);
  });

  it.each(RUN_EXAMPLES)("$name", ({ accounts, sentKeys, expected }) => {
    expect(planAlerts([importAlerts(accounts, IMPORT_RULES, NOW)], sentKeys)).toStrictEqual(
      expected,
    );
  });

  it("Q1 to Q6 follow each other: each run gets the keysIfSent of the one before", () => {
    let sentKeys: readonly string[] = [];
    for (const { name, accounts, sentKeys: stated, expected } of RUN_EXAMPLES) {
      expect(sentKeys, name).toEqual(stated);
      const plan = planAlerts([importAlerts(accounts, IMPORT_RULES, NOW)], sentKeys);
      expect(plan, name).toStrictEqual(expected);
      sentKeys = plan.keysIfSent;
    }
  });
});

describe("IA2 an account without a consent, or whose consent has ended, gives nothing", () => {
  it.each(KINDS)("$about", ({ progress, outcome }) => {
    const resultWith = (end: Date | null) =>
      importAlerts([account("acc-001", progress, end)], IMPORT_RULES, NOW);
    expect(resultWith(null), "no consent").toStrictEqual(NOTHING);
    for (const end of [NOW, later(NOW, -1), at("2026-01-01T00:00:00.000Z"), at(FIRST_MS)])
      expect(resultWith(end), `ended ${end.toISOString()}`).toStrictEqual(NOTHING);
    for (const end of [later(NOW, 1), CONSENT_END, at(LAST_MS)])
      expect(resultWith(end), `ends ${end.toISOString()}`).toStrictEqual(
        resultOf(["acc-001", outcome]),
      );
  });
});

describe("IA3 imported: an alert when `to` is more than maxAgeDays away, else over", () => {
  const outcomeAt = (age: number, maxAgeDays: number) =>
    importAlerts(
      [account("acc-001", imported(shift(TODAY, -age)))],
      { ...IMPORT_RULES, maxAgeDays },
      NOW,
    );

  it.each([1, 2, 3, 30])("maxAgeDays %i: every age up to three days past each limit", (max) => {
    for (let age = -max - 3; age <= max + 3; age += 1)
      expect(outcomeAt(age, max), `age ${String(age)}`).toStrictEqual(
        resultOf(["acc-001", Math.abs(age) <= max ? "over" : "due"]),
      );
  });

  it("maxAgeDays 3650, the largest in the config: the last age without an alert and the first with one", () => {
    for (const age of [3650, 3649, 0, -3649, -3650])
      expect(outcomeAt(age, 3650), String(age)).toStrictEqual(resultOf(["acc-001", "over"]));
    for (const age of [3651, 7300, -3651, -7300])
      expect(outcomeAt(age, 3650), String(age)).toStrictEqual(resultOf(["acc-001", "due"]));
  });

  it("the first and the last day of the calendar give the alert", () => {
    for (const day of [FIRST_DAY, "0099-12-31", LAST_DAY])
      expect(
        importAlerts([account("acc-001", imported(day))], IMPORT_RULES, NOW),
        day,
      ).toStrictEqual(resultOf(["acc-001", "due"]));
  });
});

describe("IA4 the age counts calendar days in the time zone", () => {
  // `midnight` is the start of the fourth day after `day` in the time zone, written out by hand.
  it.each([
    { about: "Oslo", timezone: "Europe/Oslo", day: "2026-03-06", midnight: "2026-03-09T23:00:00Z" },
    {
      about: "Oslo, clock forward",
      timezone: "Europe/Oslo",
      day: "2026-03-27",
      midnight: "2026-03-30T22:00:00Z",
    },
    {
      about: "Oslo, clock back",
      timezone: "Europe/Oslo",
      day: "2026-10-23",
      midnight: "2026-10-26T23:00:00Z",
    },
    {
      about: "Oslo, across 29 February",
      timezone: "Europe/Oslo",
      day: "2028-02-27",
      midnight: "2028-03-01T23:00:00Z",
    },
    {
      about: "Oslo, February without a 29th",
      timezone: "Europe/Oslo",
      day: "2026-02-27",
      midnight: "2026-03-02T23:00:00Z",
    },
    {
      about: "Oslo, new year",
      timezone: "Europe/Oslo",
      day: "2026-12-30",
      midnight: "2027-01-02T23:00:00Z",
    },
    { about: "UTC", timezone: "UTC", day: "2026-03-06", midnight: "2026-03-10T00:00:00Z" },
    {
      about: "New York, clock forward",
      timezone: "America/New_York",
      day: "2026-03-06",
      midnight: "2026-03-10T04:00:00Z",
    },
    {
      about: "New York, clock back",
      timezone: "America/New_York",
      day: "2026-10-30",
      midnight: "2026-11-03T05:00:00Z",
    },
    {
      about: "Kolkata",
      timezone: "Asia/Kolkata",
      day: "2026-03-06",
      midnight: "2026-03-09T18:30:00Z",
    },
    {
      about: "Kiritimati",
      timezone: "Pacific/Kiritimati",
      day: "2026-03-06",
      midnight: "2026-03-09T10:00:00Z",
    },
    {
      about: "Pago Pago",
      timezone: "Pacific/Pago_Pago",
      day: "2026-03-06",
      midnight: "2026-03-10T11:00:00Z",
    },
  ])("$about: the result changes at midnight and not before", ({ timezone, day, midnight }) => {
    const rules = { maxAgeDays: 3, timezone };
    // Seven days after `day` is four days after the last day before `midnight`, and three after the next.
    const ahead = shift(day, 7);
    const accounts = [
      account("acc-001", imported(day)),
      account("acc-002", imported(ahead)),
      account("acc-003", neverImported(day, false)),
      account("acc-004", neverImported(ahead, false)),
    ];
    const before = resultOf(["acc-001", "over"], ["acc-002", "due"], ["acc-004", "due"]);
    const after = resultOf(["acc-001", "due"], ["acc-002", "over"], ["acc-003", "due"]);
    const start = at(midnight);
    expect(importAlerts(accounts, rules, later(start, -1)), "before").toStrictEqual(before);
    expect(importAlerts(accounts, rules, start), "midnight").toStrictEqual(after);
    // The whole day has the same result: its last hour is 22 to 24 hours after midnight.
    expect(importAlerts(accounts, rules, later(start, 22 * 3_600_000)), "late").toStrictEqual(
      after,
    );
  });

  it("at the same time the result differs between two time zones with different calendar days", () => {
    // 11 March 00:30 in Kiritimati and 9 March 23:30 in Pago Pago.
    const now = at("2026-03-10T10:30:00.000Z");
    const accounts = [
      account("acc-001", imported("2026-03-07")),
      account("acc-002", imported("2026-03-13")),
    ];
    const resultIn = (timezone: string) => importAlerts(accounts, { maxAgeDays: 3, timezone }, now);
    expect(resultIn("Pacific/Kiritimati")).toStrictEqual(
      resultOf(["acc-001", "due"], ["acc-002", "over"]),
    );
    expect(resultIn("Pacific/Pago_Pago")).toStrictEqual(
      resultOf(["acc-001", "over"], ["acc-002", "due"]),
    );
  });
});

describe("IA5 an account for which nothing was ever imported", () => {
  const resultFor = (progress: ImportProgress, maxAgeDays = 3) =>
    importAlerts([account("acc-001", progress)], { ...IMPORT_RULES, maxAgeDays }, NOW);
  const DUE = resultOf(["acc-001", "due"]);

  it("never tried gives the alert, whatever maxAgeDays is", () => {
    for (const max of [1, 3, 3650])
      expect(resultFor(NEVER_TRIED, max), String(max)).toStrictEqual(DUE);
  });

  it("tried on another day too gives the alert, whatever lastTried and maxAgeDays are", () => {
    for (const age of [-4, -3, -1, 0, 1, 3, 4])
      for (const max of [1, 3, 3650])
        expect(
          resultFor(neverImported(shift(TODAY, -age), true), max),
          `${String(age)}, ${String(max)}`,
        ).toStrictEqual(DUE);
    for (const day of [FIRST_DAY, LAST_DAY])
      expect(resultFor(neverImported(day, true)), day).toStrictEqual(DUE);
  });

  it.each([1, 3, 30])(
    "tried on one day only, maxAgeDays %i: neither an alert nor over until that day is too far away",
    (max) => {
      for (let age = -max - 3; age <= max + 3; age += 1)
        expect(
          resultFor(neverImported(shift(TODAY, -age), false), max),
          `age ${String(age)}`,
        ).toStrictEqual(Math.abs(age) <= max ? NOTHING : DUE);
    },
  );
});

describe("IA6 a stored state that is not valid, and a consent that cannot be read", () => {
  it("stored-invalid gives the alert and no over, whatever maxAgeDays is", () => {
    for (const maxAgeDays of [1, 3, 3650])
      expect(
        importAlerts([account("acc-001", STORED_INVALID)], { ...IMPORT_RULES, maxAgeDays }, NOW),
      ).toStrictEqual(resultOf(["acc-001", "due"]));
  });

  it.each(KINDS)(
    "an unreadable consent gives the result of one that has not ended: $about",
    ({ progress, outcome }) => {
      const resultWith = (end: Date | "unreadable") =>
        importAlerts([account("acc-001", progress, end)], IMPORT_RULES, NOW);
      expect(resultWith("unreadable")).toStrictEqual(resultOf(["acc-001", outcome]));
      expect(resultWith("unreadable")).toStrictEqual(resultWith(CONSENT_END));
    },
  );
});

describe("IA7 the key, the text and the order", () => {
  it("the key and the text, written out, are the same for every cause", () => {
    expect(CAUSES).toHaveLength(7);
    for (const progress of CAUSES)
      expect(
        importAlerts([account("acc-001", progress)], IMPORT_RULES, NOW),
        JSON.stringify(progress),
      ).toStrictEqual({
        due: [
          {
            key: "import-stopped:acc-001",
            text: "The import of at least one account fails or has stopped, so new transactions are missing. To see which: pnpm finance:check --show-imports",
          },
        ],
        over: [],
      });
  });

  it("the key that is over is the same key", () => {
    expect(importAlerts([account("acc-001", imported(TODAY))], IMPORT_RULES, NOW)).toStrictEqual({
      due: [],
      over: ["import-stopped:acc-001"],
    });
  });

  it("the account id is in the key as it is, and never in the text", () => {
    for (const id of ["MARKER", "1:acc", "import-stopped:acc-001", " a b ", "Å-é", "acc%20"]) {
      const { due } = importAlerts([account(id, NEVER_TRIED)], IMPORT_RULES, NOW);
      expect(due).toStrictEqual([{ key: `import-stopped:${id}`, text: STOPPED_TEXT }]);
      expect(importAlerts([account(id, imported(TODAY))], IMPORT_RULES, NOW).over).toStrictEqual([
        `import-stopped:${id}`,
      ]);
    }
  });

  it("due and over follow the order of the accounts, and not that of the ids or causes", () => {
    const accounts = [
      account("acc-009", imported(TODAY)),
      account("acc-005", STORED_INVALID),
      account("acc-007", NEVER_TRIED),
      account("acc-001", imported(TODAY)),
      account("acc-004", NEVER_TRIED, null),
      account("acc-002", imported("2026-01-01")),
      account("acc-008", neverImported(TODAY, false)),
      account("acc-006", neverImported(TODAY, true)),
      account("acc-003", imported("2026-03-09")),
    ];
    const keys = (...numbers: readonly number[]) =>
      numbers.map((n) => stoppedKey(`acc-00${String(n)}`));
    const forward = importAlerts(accounts, IMPORT_RULES, NOW);
    expect(forward.due.map(({ key }) => key)).toEqual(keys(5, 7, 2, 6));
    expect(forward.over).toEqual(keys(9, 1, 3));
    const backward = importAlerts(accounts.toReversed(), IMPORT_RULES, NOW);
    expect(backward.due.map(({ key }) => key)).toEqual(keys(6, 2, 7, 5));
    expect(backward.over).toEqual(keys(3, 1, 9));
  });

  it("no account gives nothing", () => {
    expect(importAlerts([], IMPORT_RULES, NOW)).toStrictEqual(NOTHING);
  });
});

describe("IA8 with planAlerts", () => {
  const S1 = stoppedKey("acc-001");
  const planFor = (progress: ImportProgress, sentKeys: readonly string[], end = CONSENT_END) =>
    planAlerts([importAlerts([account("acc-001", progress, end)], IMPORT_RULES, NOW)], sentKeys);
  const PLANNED = { message: messageOf(STOPPED_TEXT), keysIfSent: [S1], keysIfNotSent: [] };
  const REMEMBERED = { message: null, keysIfSent: [S1], keysIfNotSent: [S1] };

  it("an import that stays stopped is planned once, from each cause to each other cause", () => {
    for (const first of CAUSES)
      for (const next of CAUSES) {
        const plan = planFor(first, []);
        expect(plan).toStrictEqual(PLANNED);
        expect(planFor(next, plan.keysIfSent)).toStrictEqual(REMEMBERED);
      }
  });

  it("a message that was not sent is planned again", () => {
    expect(planFor(NEVER_TRIED, planFor(NEVER_TRIED, []).keysIfNotSent)).toStrictEqual(PLANNED);
  });

  it("after a run in which the import works, it is planned again", () => {
    const works = planFor(imported(TODAY), [S1]);
    expect(works).toStrictEqual({ message: null, keysIfSent: [], keysIfNotSent: [] });
    for (const progress of CAUSES)
      expect(planFor(progress, works.keysIfSent)).toStrictEqual(PLANNED);
  });

  it("a run in which the import neither works nor is stopped does not forget the key", () => {
    // The consent has ended, or the state was lost and the first attempt on a new day failed.
    expect(planFor(imported(TODAY), [S1], NOW)).toStrictEqual(REMEMBERED);
    expect(planFor(neverImported(TODAY, false), [S1])).toStrictEqual(REMEMBERED);
  });

  it("several stopped accounts give one line, and all their keys are in keysIfSent", () => {
    const accounts = CAUSES.map((progress, i) => account(`acc-00${String(i + 1)}`, progress));
    const keys = accounts.map(({ accountId }) => stoppedKey(accountId));
    expect(keys).toHaveLength(7);
    expect(planAlerts([importAlerts(accounts.toReversed(), IMPORT_RULES, NOW)], [])).toStrictEqual({
      message: messageOf(STOPPED_TEXT),
      keysIfSent: keys,
      keysIfNotSent: [],
    });
  });

  it("a state that is not valid can also fail the balance check: both lines are in the message", () => {
    const found = [
      balanceAlerts([failed("acc-001")]),
      importAlerts([account("acc-001", STORED_INVALID)], IMPORT_RULES, NOW),
    ];
    expect(planAlerts(found, [])).toStrictEqual({
      message: messageOf(TEXT.failed, STOPPED_TEXT),
      keysIfSent: ["balance-check-failed:acc-001", S1],
      keysIfNotSent: [],
    });
  });
});

describe("IA1 the code of importAlerts imports only types of src/core, logs nothing and reads no clock", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** The imports and re-exports of a file from another module that are not only types. */
  function valueImports(file: string, text: string): string[] {
    const found: string[] = [];
    for (const s of ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true).statements) {
      if (!ts.isImportDeclaration(s) && !ts.isExportDeclaration(s)) continue;
      const from = s.moduleSpecifier;
      if (from === undefined || !ts.isStringLiteral(from) || from.text.startsWith("./")) continue;
      const typeOnly = ts.isImportDeclaration(s)
        ? s.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
        : s.isTypeOnly;
      if (!typeOnly) found.push(`${file}: ${s.getText()}`);
    }
    return found;
  }

  it("the file that declares it, and every file of the module that it uses", () => {
    const sources = new Map(moduleSources("alerts").map(({ file, text }) => [file, text]));
    const declares = /\bfunction\s+importAlerts\b|\b(?:const|let)\s+importAlerts\b/;
    const queue = [...sources].filter(([, text]) => declares.test(text)).map(([file]) => file);
    expect(queue).toHaveLength(1);
    const outside: string[] = [];
    const values: string[] = [];
    // The list grows while it is read: a file is added once, when the first file that uses it is read.
    for (const file of queue) {
      const text = sources.get(file) ?? "";
      expect(text, file).not.toBe("");
      values.push(...valueImports(file, text));
      for (const specifier of importSpecifiers(text)) {
        const own = `src/alerts/${specifier.slice(2).replace(/\.js$/, ".ts")}`;
        if (!specifier.startsWith("./")) outside.push(specifier);
        else if (!queue.includes(own)) queue.push(own);
      }
    }
    expect([...new Set(outside)]).toEqual(["../core/index.js"]);
    expect(values).toEqual([]);
  });

  it("the result depends on the argument `now` and not on the time of the clock", () => {
    for (const clock of ["2020-01-01T00:00:00Z", "2026-03-10T11:00:00Z", "2040-01-01T00:00:00Z"]) {
      vi.useFakeTimers({ now: at(clock) });
      const accounts = [
        account("acc-001", imported(TODAY)),
        account("acc-002", imported("2026-03-06")),
      ];
      expect(importAlerts(accounts, IMPORT_RULES, NOW), clock).toStrictEqual(
        resultOf(["acc-001", "over"], ["acc-002", "due"]),
      );
    }
  });

  it("no example writes to the console, stdout or stderr", () => {
    const spies = [
      ...(["log", "info", "warn", "error", "debug"] as const).map((name) =>
        vi.spyOn(console, name).mockImplementation(() => undefined),
      ),
      ...[process.stdout, process.stderr].map((stream) =>
        vi.spyOn(stream, "write").mockImplementation(() => true),
      ),
    ];
    const due = IMPORT_EXAMPLES.map(
      ({ accounts, rules, now }) => importAlerts(accounts, rules, now).due.length,
    );
    const calls = spies.map((spy) => spy.mock.calls.length);
    vi.restoreAllMocks();
    expect(due.filter((n) => n === 1)).toHaveLength(12);
    expect(calls).toEqual(spies.map(() => 0));
  });
});
