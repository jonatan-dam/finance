// T054 Library process: the invariants of src/actual-sync/SPEC.md § Invariants, "Property tests for the
// library process", with a process in memory and fake timers. fast-check runs with the fixed seed of
// tests/helpers/money.ts.
import { existsSync } from "node:fs";
import * as fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_CALLS,
  type CallCase,
  clientOptions,
  createLibraryClient,
  duringCall,
  failure,
  fakeLibrary,
  installLibraryCleanup,
  LIBRARY_ERROR_KINDS,
  LIMIT_MS,
  OPEN,
  pass,
  runFolders,
  settle,
  success,
  track,
  type Tracked,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed (fc.configureGlobal)
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, openAt, PATIENCE_MS } from "../../tests/helpers/work-folder.js";

installLibraryCleanup();
beforeEach(() => {
  vi.useFakeTimers();
});

/** One thing that happens: in the app (a call, `close`), in the process, or on the clock. */
type Happening =
  | { readonly what: "call"; readonly call: CallCase }
  | { readonly what: "close" }
  /** The right answer to the last message, or an error kind for it. */
  | { readonly what: "answer" }
  | { readonly what: "error"; readonly kind: string }
  | { readonly what: "wrong"; readonly message: unknown }
  | { readonly what: "pass"; readonly ms: number }
  /** The process ends by itself, or at last after it was ended. */
  | { readonly what: "end" };

const happening: fc.Arbitrary<Happening> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      what: fc.constant("call" as const),
      call: fc.constantFrom(...ALL_CALLS),
    }),
  },
  { weight: 8, arbitrary: fc.constant({ what: "answer" as const }) },
  {
    weight: 1,
    arbitrary: fc.record({
      what: fc.constant("error" as const),
      kind: fc.constantFrom(...LIBRARY_ERROR_KINDS),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ what: fc.constant("wrong" as const), message: fc.jsonValue() }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      what: fc.constant("pass" as const),
      ms: fc.oneof(
        fc.integer({ min: 0, max: LIMIT_MS + 1 }),
        fc.constantFrom(LIMIT_MS - 1, LIMIT_MS),
      ),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ what: "end" as const }) },
  { weight: 1, arbitrary: fc.constant({ what: "close" as const }) },
);

/** Most runs begin with a budget that is open, so that the other calls get their turn. */
const story = fc
  .tuple(
    fc.oneof(
      { weight: 1, arbitrary: fc.constant([]) },
      {
        weight: 4,
        arbitrary: fc.constant<Happening[]>([{ what: "call", call: OPEN }, { what: "answer" }]),
      },
    ),
    fc.array(happening, { maxLength: 25 }),
  )
  .map(([begin, rest]) => [...begin, ...rest]);

/** Plays a story with a new client and checks every invariant after each happening. */
async function play(happenings: readonly Happening[], survives: boolean): Promise<void> {
  const place = makePlace();
  const library = fakeLibrary(survives);
  const client = createLibraryClient(clientOptions(place), library.start);
  const results: { readonly name: string; readonly at: number; readonly result: Tracked }[] = [];
  let clock = 0;
  let closed = false;
  /** The call that the process has not answered yet, by the number of its message. */
  let waiting: { readonly call: CallCase; readonly message: number } | null = null;
  /** The number of messages when the client had to stop sending; null as long as it may send. */
  let last: number | null = null;

  const begin = (name: string, promise: Promise<unknown>) => {
    const result = track(promise);
    results.push({ name, at: clock, result });
    return result;
  };

  const check = () => {
    const [process] = library.started;
    expect(library.started.length).toBeLessThanOrEqual(1);
    for (const { name, at, result } of results) {
      const state = result.state();
      if (state === "pending") expect(clock - at, `${name} waits`).toBeLessThan(LIMIT_MS);
      else expect(state, name).toHaveProperty("ok");
    }
    const open = results.filter(
      ({ name, result }) => name !== "close" && result.state() === "pending",
    );
    expect(open.length).toBeLessThanOrEqual(1);
    if (!process) return;
    expect(process.sent.map(({ id }) => id)).toEqual(process.sent.map((_, i) => i + 1));
    if (last !== null) expect(process.sent).toHaveLength(last);
    expect(JSON.stringify(process.sent.slice(1))).not.toMatch(/MARK-(key|password)/);
    if (process.exists()) expect(existsSync(process.folder)).toBe(true);
    else if (closed) expect(existsSync(process.folder)).toBe(false);
  };

  const step = async (now: Happening): Promise<void> => {
    const [process] = library.started;
    const sent = process?.sent.length ?? 0;
    switch (now.what) {
      case "call": {
        const result = begin(now.call.name, now.call.make(client));
        await settle();
        const after = library.started[0]?.sent.length ?? 0;
        if (after > sent) {
          expect(waiting, "a message is still waiting for its answer").toBeNull();
          expect(after).toBe(sent + 1);
          expect(result.state()).toBe("pending");
          waiting = { call: now.call, message: after };
        } else if (last !== null) expect(result.state()).toStrictEqual(failure("failed"));
        return;
      }
      case "close":
        begin("close", client.close());
        closed = true;
        last ??= sent;
        waiting = null;
        return;
      case "answer":
      case "error": {
        if (!process?.exists() || waiting === null) return;
        const result = now.what === "error" ? failure(now.kind) : success(waiting.call.value);
        if (now.what === "error" && waiting.call === OPEN) last ??= sent;
        process.say({ id: waiting.message, result });
        waiting = null;
        return;
      }
      case "wrong":
        if (!process?.exists()) return;
        process.say(now.message);
        last ??= sent;
        waiting = null;
        return;
      case "pass": {
        clock += now.ms;
        await pass(now.ms);
        const isTimeout = ({ name, result }: (typeof results)[number]) =>
          name !== "close" && JSON.stringify(result.state()) === JSON.stringify(failure("timeout"));
        if (results.some(isTimeout)) {
          last ??= sent;
          waiting = null;
        }
        return;
      }
      case "end":
        if (!process) return;
        process.end();
        last ??= sent;
        waiting = null;
    }
  };

  for (const now of happenings) {
    await step(now);
    await settle();
    check();
  }

  // In the end: close, and the process goes away at last.
  await step({ what: "close" });
  await step({ what: "end" });
  await step({ what: "pass", ms: LIMIT_MS });
  check();
  for (const { name, result } of results) expect(result.state(), name).not.toBe("pending");
  expect(runFolders(place)).toEqual([]);
  openAt(place).remove(); // throws unless the lock is free
}

describe("invariants: one result for each call in time, ids in order, the folder stays as long as the process", () => {
  for (const [what, survives] of [
    ["goes away when it is ended", false],
    ["outlives SIGKILL for a while", true],
  ] as const)
    it(
      `for any sequence of calls, answers, wrong messages, silence and exits, with a process that ${what}`,
      async () => {
        await fc.assert(
          fc.asyncProperty(story, (happenings) => play(happenings, survives)),
          { numRuns: 150 },
        );
      },
      PATIENCE_MS * 2,
    );
});

describe("invariants: checking answers", () => {
  it(
    "no arbitrary message is taken for an answer",
    async () => {
      await fc.assert(
        fc.asyncProperty(fc.constantFrom(...ALL_CALLS), fc.jsonValue(), async (call, value) => {
          const { process, result } = await duringCall(call, makePlace());
          process.say(value);
          await settle();
          expect(result.state()).toStrictEqual(failure("invalid-response"));
        }),
        { numRuns: 100 },
      );
    },
    PATIENCE_MS,
  );

  it(
    "every list of entries of the right form is passed on unchanged",
    async () => {
      const day = fc.date({
        min: new Date("1900-01-01"),
        max: new Date("2199-12-31"),
        noInvalidDate: true,
      });
      const entries = fc.uniqueArray(
        fc.record({
          actualId: fc.string({ minLength: 1 }),
          importedId: fc.option(fc.string()),
          amount: fc.maxSafeInteger(),
          date: day.map((d) => d.toISOString().slice(0, 10)),
          cleared: fc.boolean(),
          reconciled: fc.boolean(),
          split: fc.boolean(),
          transfer: fc.boolean(),
        }),
        { selector: (e) => e.actualId },
      );
      const call = ALL_CALLS.find(({ name }) => name === "entries") ?? OPEN;
      await fc.assert(
        fc.asyncProperty(entries, async (value) => {
          const { process, result } = await duringCall(call, makePlace());
          process.answer(success(value));
          await settle();
          expect(result.state()).toStrictEqual(success(value));
        }),
        { numRuns: 100 },
      );
    },
    PATIENCE_MS,
  );
});
