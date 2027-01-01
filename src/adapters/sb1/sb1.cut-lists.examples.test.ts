// T201 SB1 adapter, cut lists: when a list is whole (SPEC.md § Cut lists, Assessment and What the parser gives;
// acceptance criterion CL7; synthetic examples C1 to C8 on a fake server). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answersOf,
  type FakeItem,
  type FakeServer,
  fetchAndParse,
  onDays,
  textOfItem,
} from "../../../tests/helpers/sb1-cut-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  item,
  type Members,
  parsed,
  parseText,
  stored,
  type StoredParts,
} from "../../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readerHarness } from "../../../tests/helpers/sb1-reader.js";
import type { Sb1Incomplete } from "./index.js";

const march = (...days: readonly string[]) => onDays(...days.map((day) => `2026-03-${day}`));
/** The items of these days come first, so they are the ones that stay when the list is cut. */
const keeping =
  (...days: readonly string[]) =>
  (items: readonly FakeItem[]) => [
    ...items.filter(({ day }) => days.includes(day.slice(-2))),
    ...items.filter(({ day }) => !days.includes(day.slice(-2))),
  ];
const first503 = (times: number) => (n: number) => (n <= times ? reply(503) : undefined);

const ORDINARY = [
  ...march("05", "12"),
  { kroner: 3, day: "2026-01-10" },
  { kroner: 4, day: "2026-01-20" },
];
const QUIET = march("09");

type Example = {
  readonly what: string;
  readonly server: Omit<FakeServer, "limit" | "holds"> & { readonly items: readonly FakeItem[] };
  readonly othersMost?: number | null;
  readonly maxRetries?: number;
  readonly incomplete: readonly Sb1Incomplete[];
  /** The amounts of the batch. */
  readonly kroner: readonly number[];
  readonly sent: number;
  readonly longer: number | null;
  readonly most: number | null;
};

const EXAMPLES: readonly Example[] = [
  {
    what: "C1 empty",
    server: { items: [] },
    incomplete: [],
    kroner: [],
    sent: 1,
    longer: null,
    most: 0,
  },
  {
    what: "C2 ordinary",
    server: { items: ORDINARY },
    incomplete: [],
    kroner: [1, 2],
    sent: 2,
    longer: 3,
    most: 3,
  },
  {
    what: "C3 one day",
    server: { items: march(...Array.from({ length: 10 }, () => "09")) },
    incomplete: ["not-shown"],
    kroner: [1, 2, 3],
    sent: 2,
    longer: 3,
    most: 3,
  },
  {
    what: "C4 the middle",
    server: { items: march("01", "05", "09", "20"), order: keeping("01", "09", "20") },
    incomplete: ["not-shown"],
    kroner: [1, 3, 4],
    sent: 2,
    longer: 3,
    most: 3,
  },
  {
    what: "C5 days ignored",
    server: {
      items: march("01", "05", "09", "20", "25"),
      order: keeping("01", "09", "20"),
      ignoresDays: true,
    },
    incomplete: ["not-shown"],
    kroner: [1, 3, 4],
    sent: 2,
    longer: 3,
    most: 3,
  },
  {
    what: "C6 quiet, othersMost null",
    server: { items: QUIET },
    othersMost: null,
    incomplete: ["not-shown"],
    kroner: [1],
    sent: 2,
    longer: 1,
    most: 1,
  },
  {
    what: "C6 quiet, othersMost 3",
    server: { items: QUIET },
    othersMost: 3,
    incomplete: [],
    kroner: [1],
    sent: 1,
    longer: null,
    most: 1,
  },
  {
    what: "C6 quiet, othersMost 1",
    server: { items: QUIET },
    othersMost: 1,
    incomplete: ["not-shown"],
    kroner: [1],
    sent: 2,
    longer: 1,
    most: 1,
  },
  {
    what: "C7 at once, with maxRetries 0",
    server: { items: ORDINARY },
    maxRetries: 0,
    incomplete: [],
    kroner: [1, 2],
    sent: 2,
    longer: 3,
    most: 3,
  },
  {
    what: "C7 after one 503, with maxRetries 1",
    server: { items: ORDINARY, instead: first503(1) },
    maxRetries: 1,
    incomplete: ["not-shown"],
    kroner: [1, 2],
    sent: 2,
    longer: null,
    most: 2,
  },
  {
    what: "C7 after one 503, with maxRetries 2",
    server: { items: ORDINARY, instead: first503(1) },
    maxRetries: 2,
    incomplete: [],
    kroner: [1, 2],
    sent: 3,
    longer: 3,
    most: 3,
  },
  {
    what: "C7 after two 503, with maxRetries 2",
    server: { items: ORDINARY, instead: first503(2) },
    maxRetries: 2,
    incomplete: ["not-shown"],
    kroner: [1, 2],
    sent: 3,
    longer: null,
    most: 2,
  },
  {
    what: "C8 errors",
    server: { items: QUIET, errors: () => '["E"]' },
    incomplete: ["errors"],
    kroner: [1],
    sent: 1,
    longer: null,
    most: null,
  },
];

describe("CL7 the examples, fetched from a fake server with a limit of 3 and then parsed", () => {
  it.each(EXAMPLES)("$what", async (example) => {
    const { items, ...server } = example.server;
    const h = readerHarness({
      transactions: answersOf({ limit: 3, holds: () => items, ...server }),
      options: { maxRetries: example.maxRetries ?? 2 },
    });
    const result = await fetchAndParse(h, { othersMost: example.othersMost ?? null });
    expect(result.incomplete).toStrictEqual(example.incomplete);
    expect(result.batch.pendingComplete).toBe(example.incomplete.length === 0);
    expect([...result.kroner].sort()).toEqual(example.kroner);
    expect(result.skipped).toEqual([]);
    expect(result.longer).toBe(example.longer);
    expect(result.requests).toStrictEqual({
      sent: example.sent,
      most: example.most,
      stoppedBy: null,
    });
    expect(h.sentTo("transactions")).toHaveLength(example.sent);
  });
});

/** What the parser says of these items; `longer` is null, so that only `others` can show the list to be whole. */
const judged = (items: readonly string[], parts: StoredParts & { readonly more?: Members }) =>
  parsed(parseText(stored(items, { longer: "null", ...parts })));
const at = (...instants: readonly string[]): string[] =>
  instants.map((instant) => item({ date: String(Date.parse(instant)) }));

describe("CL7 a close list and others, in the parser", () => {
  const CLOSE = march("11", "09", "10").map(textOfItem);

  it.each([
    ["one item and others 2", march("09").map(textOfItem), "2"],
    ["three items on three days in a row, in any order, and others 4", CLOSE, "4"],
    ["three items on one day and others 4", march("09", "09", "09").map(textOfItem), "4"],
    ["the largest others", CLOSE, "9007199254740991"],
    [
      "the start of 9 March and the end of 11 March in Norway",
      at("2026-03-08T23:00:00Z", "2026-03-11T22:59:59Z"),
      "3",
    ],
    [
      "28 to 30 March, when the clock in Norway changes",
      at("2026-03-27T23:00:00Z", "2026-03-30T21:59:59Z"),
      "3",
    ],
  ])("%s: complete", (_what, items, others) => {
    const { incomplete, batch } = judged(items, { others });
    expect(incomplete).toStrictEqual([]);
    expect(batch.pendingComplete).toBe(true);
  });

  it.each([
    ["one item and others 1", march("09").map(textOfItem), "1"],
    ["one item and others 0", march("09").map(textOfItem), "0"],
    ["three items on three days in a row, and others 3", CLOSE, "3"],
    ["three items on three days in a row, and others null", CLOSE, "null"],
    ["items on 9 and 12 March", march("09", "12").map(textOfItem), "100"],
    [
      "first and last item close, and one between them that is not",
      march("09", "20", "10").map(textOfItem),
      "100",
    ],
    [
      "the end of 8 March and the start of 11 March in Norway, little more than two days apart",
      at("2026-03-08T22:59:59Z", "2026-03-10T23:00:00Z"),
      "100",
    ],
  ])("%s: not-shown", (_what, items, others) => {
    const { incomplete, batch } = judged(items, { others });
    expect(incomplete).toStrictEqual(["not-shown"]);
    expect(batch.pendingComplete).toBe(false);
  });

  it("an item without a readable day makes the list not close", () => {
    const items = [item(), item({ date: "null" })];
    expect(judged(items, { others: "100" }).incomplete).toStrictEqual(["not-shown", "skipped"]);
  });

  it("an item that is skipped for something else has its day, and counts", () => {
    const items = [item(), item({ amount: "null" })];
    expect(judged(items, { others: "3" }).incomplete).toStrictEqual(["skipped"]);
    expect(judged(items, { others: "2" }).incomplete).toStrictEqual(["not-shown", "skipped"]);
    const far = [
      item(),
      item({ amount: "null", date: String(Date.parse("2026-03-20T12:00:00Z")) }),
    ];
    expect(judged(far, { others: "3" }).incomplete).toStrictEqual(["not-shown", "skipped"]);
  });

  it("either number is enough: longer for any list, others for a close one", () => {
    const wide = march("01", "31").map(textOfItem);
    expect(judged(wide, { longer: "3", others: "0" }).incomplete).toStrictEqual([]);
    expect(judged(wide, { longer: "2", others: "100" }).incomplete).toStrictEqual(["not-shown"]);
    expect(judged(CLOSE, { longer: "0", others: "4" }).incomplete).toStrictEqual([]);
  });

  it("an empty list is complete for any longer and others", () => {
    for (const longer of ["null", "0", "1", "9"])
      for (const others of ["null", "0", "1", "9"])
        expect(judged([], { longer, others }).incomplete).toStrictEqual([]);
  });

  it("an answer with errors has the reason errors alone, whatever the numbers are", () => {
    for (const items of [[], CLOSE])
      for (const parts of [{}, { longer: "9" }, { others: "9" }, { longer: "0", others: "0" }])
        expect(judged(items, { ...parts, more: { errors: '["E"]' } }).incomplete).toStrictEqual([
          "errors",
        ]);
  });
});
