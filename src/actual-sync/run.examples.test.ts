// T050 Actual connection: the synthetic examples Y1 to Y10 (src/actual-sync/SPEC.md § Synthetic examples,
// Connection examples; acceptance criterion C17). Inputs, calls and expected results are in
// fixtures/actual-sync/run-examples.json.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  failAt,
  type Fault,
  fakeActual,
  PUSH,
  run,
  STARTING_BALANCE,
} from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, entry } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
import type { ActualEntry, PushRecord, PushRun, PushRunOptions } from "./index.js";

type Example = {
  readonly id: string;
  readonly title: string;
  readonly mode?: PushRunOptions["mode"];
  readonly maxDeletes?: number;
  readonly accounts: readonly {
    readonly n: number;
    readonly records: readonly Partial<PushRecord>[];
    readonly pushed: readonly string[];
  }[];
  readonly entries: Readonly<Record<string, readonly ("start" | Partial<ActualEntry>)[]>>;
  readonly fault?: { readonly at: string; readonly how: Fault["how"] };
  /** Fields that a rule in Actual sets on every new entry. */
  readonly ruleSets?: Partial<ActualEntry>;
  readonly calls: readonly string[];
  readonly expected: PushRun;
};

const { runs: EXAMPLES } = readJson("fixtures/actual-sync/run-examples.json") as unknown as {
  readonly runs: readonly Example[];
};

const example = (id: string): Example => {
  const found = EXAMPLES.find((x) => x.id === id);
  if (found === undefined) expect.fail(`no example ${id} in the fixture`);
  return found;
};

const accountsOf = (x: Example) =>
  x.accounts.map((a) => account(a.n, a.records.map(booked), a.pushed));

const entriesOf = (x: Example) =>
  Object.fromEntries(
    Object.entries(x.entries).map(([id, es]) => [
      id,
      es.map((e) => (e === "start" ? STARTING_BALANCE : entry(e))),
    ]),
  );

const fakeOf = (x: Example) =>
  fakeActual({
    entries: entriesOf(x),
    ...(x.fault && { fault: failAt(x.fault.at, x.fault.how) }),
    ...(x.ruleSets && { rule: (e: ActualEntry) => ({ ...e, ...x.ruleSets }) }),
  });

describe("C17 every Connection example of the SPEC", () => {
  for (const x of EXAMPLES) {
    it(`${x.id} ${x.title}`, async () => {
      const fake = fakeOf(x);
      const { mode = PUSH.mode, maxDeletes = PUSH.maxDeletes } = x;
      const { result } = await run(fake, accountsOf(x), { mode, maxDeletes });
      expect(result).toStrictEqual(x.expected);
      expect(fake.trace()).toEqual(x.calls);
    });
  }

  it("Y2 follows from Y1: the same account again, on the budget that Y1 left behind", async () => {
    const first = fakeOf(example("Y1"));
    await run(first, accountsOf(example("Y1")));
    const second = fakeActual({ entries: first.snapshot() });
    const { result } = await run(second, accountsOf(example("Y2")));
    expect(result).toStrictEqual(example("Y2").expected);
    expect(second.trace()).toEqual(example("Y2").calls);
  });

  it("Y5 follows from Y4: the entry did reach the server, although sync failed", async () => {
    const y4 = example("Y4");
    const first = fakeActual({
      entries: entriesOf(y4),
      fault: failAt("sync", "unreachable"),
      sends: "at-once",
    });
    expect((await run(first, accountsOf(y4))).result).toStrictEqual(y4.expected);
    const second = fakeActual({ entries: first.snapshot() });
    const { result } = await run(second, accountsOf(example("Y5")));
    expect(result).toStrictEqual(example("Y5").expected);
    expect(second.trace()).toEqual(example("Y5").calls);
  });
});
