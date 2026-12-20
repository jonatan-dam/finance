// T054 Library process: checking every message from the process (src/actual-sync/SPEC.md § The client › Library
// process, "Checking answers"; acceptance criterion L4), with a process in memory and fake timers.
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entry } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNTS,
  ALL_CALLS,
  type CallCase,
  duringCall,
  ENTRIES,
  expectEnded,
  expectOnlyLock,
  failure,
  installLibraryCleanup,
  LATER_CALLS,
  openSession,
  settle,
  success,
  track,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace } from "../../tests/helpers/work-folder.js";

installLibraryCleanup();
beforeEach(() => {
  vi.useFakeTimers();
});

/** The message, sent during `call`, gives `invalid-response`; the process is ended and stays unused. */
async function expectWrong(call: CallCase, message: (id: number) => unknown): Promise<void> {
  const place = makePlace();
  const session = await duringCall(call, place);
  expect(session.result.state()).toBe("pending");
  session.process.say(message(session.process.sent.at(-1)?.id ?? 0));
  await settle();
  expect(session.result.state()).toStrictEqual(failure("invalid-response"));
  expect(session.process.kills()).toBeGreaterThan(0);
  await expectEnded(session);
  expect(await session.client.close()).toStrictEqual(success(null));
  expectOnlyLock(place);
}

const without = (value: object, key: string) =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

describe("L4 a message of the wrong form gives invalid-response, whatever the call is", () => {
  /** Each makes a message from the right one. */
  const WRONG: readonly (readonly [string, (id: number, value: unknown) => unknown])[] = [
    ["null", () => null],
    ["a text", () => "ok"],
    ["a number", (id) => id],
    ["a list", (id, value) => [{ id, result: success(value) }]],
    ["an empty object", () => ({})],
    ["without id", (_, value) => ({ result: success(value) })],
    ["without result", (id) => ({ id })],
    ["with an extra key", (id, value) => ({ id, result: success(value), extra: null })],
    ["with the id of the call before", (id, value) => ({ id: id - 1, result: success(value) })],
    ["with the id of the next call", (id, value) => ({ id: id + 1, result: success(value) })],
    ["with the id as a text", (id, value) => ({ id: String(id), result: success(value) })],
    ["with a result that is null", (id) => ({ id, result: null })],
    ["with a result that is a list", (id) => ({ id, result: [] })],
    ["with a result without ok", (id, value) => ({ id, result: { value } })],
    ["with a result without value", (id) => ({ id, result: { ok: true } })],
    ["with ok that is not a boolean", (id, value) => ({ id, result: { ok: 1, value } })],
    ["with ok false and a value", (id, value) => ({ id, result: { ok: false, value } })],
    ["with ok true and an error", (id) => ({ id, result: { ok: true, error: "failed" } })],
    [
      "with an extra key in a good result",
      (id, value) => ({ id, result: { ok: true, value, extra: null } }),
    ],
    [
      "with an extra key in a failure",
      (id) => ({ id, result: { ok: false, error: "failed", extra: null } }),
    ],
    ["with a failure without error", (id) => ({ id, result: { ok: false } })],
    ["with an error that is not a text", (id) => ({ id, result: { ok: false, error: null } })],
    ["with an unknown error kind", (id) => ({ id, result: failure("synthetic-kind") })],
    ["with the name of an object method as error", (id) => ({ id, result: failure("toString") })],
    ["with the error timeout", (id) => ({ id, result: failure("timeout") })],
    ["with the error busy", (id) => ({ id, result: failure("busy") })],
    ["with the error work-folder", (id) => ({ id, result: failure("work-folder") })],
    ["with the error cleanup-failed", (id) => ({ id, result: failure("cleanup-failed") })],
  ];
  for (const [what, make] of WRONG)
    it(`a message ${what.startsWith("with") ? what : `that is ${what}`}`, async () => {
      for (const call of ALL_CALLS) await expectWrong(call, (id) => make(id, call.value));
    });
});

describe("L4 a value that breaks one rule of the table gives invalid-response", () => {
  const callNamed = (name: string): CallCase => {
    const call = ALL_CALLS.find((c) => c.name === name);
    if (!call) throw new Error(`no call ${name}`);
    return call;
  };
  const expectWrongValue = (name: string, value: unknown) =>
    expectWrong(callNamed(name), (id) => ({ id, result: success(value) }));

  const OPEN_VALUES: readonly (readonly [string, unknown])[] = [
    ["null", null],
    ["a text", "26.12.0"],
    ["a list", []],
    ["no serverVersion", {}],
    ["an extra key", { serverVersion: "26.12.0", extra: null }],
    ["a version that is a number", { serverVersion: 26 }],
  ];
  for (const [what, value] of OPEN_VALUES)
    it(`open: ${what}`, async () => {
      await expectWrongValue("open", value);
    });

  const [account] = ACCOUNTS;
  const ACCOUNT_ITEMS: readonly (readonly [string, unknown])[] = [
    ["null", null],
    ["a text", "act-009"],
    ["an account without id", without({ ...account }, "actualAccountId")],
    ["an account without closed", { actualAccountId: "act-009" }],
    ["an account with an extra key", { actualAccountId: "act-009", closed: false, name: "x" }],
    ["an empty id", { actualAccountId: "", closed: false }],
    ["an id that is a number", { actualAccountId: 9, closed: false }],
    ["closed that is null", { actualAccountId: "act-009", closed: null }],
    ["the id of another account", { actualAccountId: "act-001", closed: true }],
  ];
  for (const [what, item] of ACCOUNT_ITEMS)
    it(`accounts: ${what} among good ones`, async () => {
      await expectWrongValue("accounts", [...ACCOUNTS, item]);
      await expectWrongValue("accounts", [item, ...ACCOUNTS]);
    });

  const good = entry({ actualId: "e9" });
  const ENTRY_ITEMS: readonly (readonly [string, unknown])[] = [
    ["null", null],
    ["a list", []],
    ...Object.keys(good).map((key) => [`an entry without ${key}`, without(good, key)] as const),
    ["an entry with an extra key", { ...good, notes: "x" }],
    ["an empty id", { ...good, actualId: "" }],
    ["an id that is null", { ...good, actualId: null }],
    ["the id of another entry", { ...good, actualId: "e1" }],
    ["an importedId that is a number", { ...good, importedId: 1 }],
    ["the amount 1.5", { ...good, amount: 1.5 }],
    ["the amount 2^53", { ...good, amount: 2 ** 53 }],
    ["the amount -2^53", { ...good, amount: -(2 ** 53) }],
    ["an amount that is a text", { ...good, amount: "-12000" }],
    ["an amount that is null", { ...good, amount: null }],
    ["the date 2026-02-30", { ...good, date: "2026-02-30" }],
    ["the date 2026-13-01", { ...good, date: "2026-13-01" }],
    ["the date 2027-02-29, not a leap year", { ...good, date: "2027-02-29" }],
    ["a date without zeros", { ...good, date: "2026-3-1" }],
    ["a date with a time", { ...good, date: "2026-03-01T00:00:00Z" }],
    ["a date with a line end", { ...good, date: "2026-03-01\n" }],
    ["an empty date", { ...good, date: "" }],
    ["a date that is a number", { ...good, date: 20260301 }],
    ["a date that is null", { ...good, date: null }],
    ["a date in a list", { ...good, date: ["2026-03-01"] }],
    ["cleared that is a number", { ...good, cleared: 1 }],
    ["reconciled that is null", { ...good, reconciled: null }],
    ["split that is a text", { ...good, split: "false" }],
    ["transfer that is a number", { ...good, transfer: 0 }],
  ];
  for (const [what, item] of ENTRY_ITEMS)
    it(`entries: ${what} among good ones`, async () => {
      await expectWrongValue("entries", [...ENTRIES, item]);
      await expectWrongValue("entries", [item, ...ENTRIES]);
    });

  for (const name of ["accounts", "entries"])
    it(`${name}: something that is not a list`, async () => {
      for (const value of [null, "", {}, { 0: ACCOUNTS[0], length: 1 }])
        await expectWrongValue(name, value);
    });

  for (const name of ["create", "update", "remove", "sync"])
    it(`${name}: anything but null`, async () => {
      for (const value of [true, 0, "", {}, []]) await expectWrongValue(name, value);
    });
});

describe("L4 values at the edge of the rules are passed on unchanged", () => {
  const FINE: readonly (readonly [string, string, unknown])[] = [
    ["open", "no version", { serverVersion: null }],
    ["open", "an empty version", { serverVersion: "" }],
    ["accounts", "no account", []],
    ["entries", "no entry", []],
    [
      "entries",
      "the largest and smallest amounts, 0, a leap day, and the same or an empty importedId",
      [
        { ...entry({ actualId: "e1" }), amount: Number.MAX_SAFE_INTEGER },
        { ...entry({ actualId: "e2" }), amount: Number.MIN_SAFE_INTEGER },
        { ...entry({ actualId: "e3", importedId: "", date: "2028-02-29" }), amount: 0 },
      ],
    ],
  ];
  for (const [name, what, value] of FINE)
    it(`${name}: ${what}`, async () => {
      const call = ALL_CALLS.find((c) => c.name === name);
      if (!call) throw new Error(`no call ${name}`);
      const { process, result } = await duringCall(call, makePlace());
      process.answer(success(value));
      await settle();
      expect(result.state()).toStrictEqual(success(value));
      expect(process.kills()).toBe(0);
    });
});

describe("L4 a message while no call is in progress", () => {
  const UNASKED: readonly (readonly [string, unknown])[] = [
    ["a second answer to the last call", { id: 1, result: success({ serverVersion: null }) }],
    ["an answer to the next call", { id: 2, result: success(ACCOUNTS) }],
    ["something else", "hello"],
  ];
  for (const [what, message] of UNASKED)
    it(`${what} ends the process, and the next call gives failed`, async () => {
      const place = makePlace();
      const session = await openSession(place);
      session.process.say(message);
      await settle();
      expect(session.process.kills()).toBeGreaterThan(0);
      await expectEnded(session);
      expect(await session.client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    });

  it("is not taken as the answer to a call that comes after it", async () => {
    const session = await openSession(makePlace(), true);
    session.process.say({ id: 2, result: success(null) });
    const [accounts] = LATER_CALLS;
    if (!accounts) throw new Error("no calls");
    const result = track(accounts.make(session.client));
    await settle();
    expect(result.state()).toStrictEqual(failure("failed"));
  });
});

it("L4 messages from a process that the client has ended are ignored", async () => {
  for (const call of ALL_CALLS) {
    const session = await duringCall(call, makePlace(), true);
    session.process.say("wrong");
    session.process.answer(success(call.value));
    await settle();
    expect(session.result.state()).toStrictEqual(failure("invalid-response"));
    session.process.answer(success(call.value));
    await expectEnded(session);
  }
});
