// T054 Library process: messages, time limits, the end of the process and calls out of order
// (src/actual-sync/SPEC.md § The client › Library process; acceptance criteria L3, L5, L6 and L7), with a
// process in memory and fake timers. library.process.test.ts repeats the main cases with real processes.
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_CALLS,
  clientOptions,
  createLibraryClient,
  duringCall,
  expectEnded,
  expectOnlyLock,
  failure,
  fakeLibrary,
  installLibraryCleanup,
  LATER_CALLS,
  LIMIT_MS,
  only,
  OPEN,
  openSession,
  pass,
  settle,
  success,
  track,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, tree } from "../../tests/helpers/work-folder.js";

installLibraryCleanup();
beforeEach(() => {
  vi.useFakeTimers();
});

describe("L3 the messages", () => {
  it("each call sends one message with the next id and its arguments, and gives the value", async () => {
    const { client, process } = await openSession(makePlace());
    for (const [i, call] of LATER_CALLS.entries()) {
      const result = track(call.make(client));
      await settle();
      expect(process.sent).toHaveLength(i + 2);
      expect(process.sent.at(-1)).toStrictEqual({ id: i + 2, call: call.name, ...call.fields });
      expect(result.state()).toBe("pending");
      process.answer(success(call.value));
      await settle();
      expect(result.state()).toStrictEqual(success(call.value));
    }
    expect(process.kills()).toBe(0);
  });
});

describe("L5 the time limit", () => {
  for (const call of ALL_CALLS) {
    it(`${call.name}: no answer gives timeout when the limit has passed and not before`, async () => {
      const place = makePlace();
      // The process outlives SIGKILL for a while: the call does not wait for that.
      const session = await duringCall(call, place, true);
      const { process, result } = session;
      await pass(LIMIT_MS - 1);
      expect(result.state()).toBe("pending");
      expect(process.kills()).toBe(0);
      await pass(1);
      expect(result.state()).toStrictEqual(failure("timeout"));
      expect(process.kills()).toBeGreaterThan(0);
      process.answer(success(call.value)); // too late
      await settle();
      expect(result.state()).toStrictEqual(failure("timeout"));
      await expectEnded(session);
    });

    it(`${call.name}: an answer just before the limit is used, and the limit then no longer counts`, async () => {
      const { client, process, result } = await duringCall(call, makePlace());
      await pass(LIMIT_MS - 1);
      process.answer(success(call.value));
      await settle();
      expect(result.state()).toStrictEqual(success(call.value));
      await pass(LIMIT_MS * 2);
      expect(process.kills()).toBe(0);
      // The next call has a full limit of its own.
      const next = track(client.sync());
      await pass(LIMIT_MS - 1);
      expect(next.state()).toBe("pending");
      await pass(1);
      expect(next.state()).toStrictEqual(failure("timeout"));
    });
  }

  for (const [stepTimeoutMs, before] of [
    [1, 0],
    [2_147_483_647, 2_147_483_646],
  ] as const)
    it(`the limit ${String(stepTimeoutMs)} is kept exactly`, async () => {
      const library = fakeLibrary();
      const options = clientOptions(makePlace(), { stepTimeoutMs });
      const opening = track(createLibraryClient(options, library.start).open());
      await pass(before);
      expect(opening.state()).toBe("pending");
      await pass(1);
      expect(opening.state()).toStrictEqual(failure("timeout"));
      expect(only(library).kills()).toBeGreaterThan(0);
    });
});

describe("L6 the process ends by itself", () => {
  for (const call of ALL_CALLS)
    it(`during ${call.name}: the call gives failed at once, and close removes the folder`, async () => {
      const place = makePlace();
      const session = await duringCall(call, place);
      expect(session.result.state()).toBe("pending");
      session.process.end();
      await settle();
      expect(session.result.state()).toStrictEqual(failure("failed"));
      await expectEnded(session);
      expect(await session.client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    });

  it("between two calls: the next one gives failed, and close removes the folder", async () => {
    const place = makePlace();
    const session = await openSession(place);
    session.process.end();
    await settle();
    await expectEnded(session);
    expect(await session.client.close()).toStrictEqual(success(null));
    expectOnlyLock(place);
  });

  it("the folder stays until close", async () => {
    const place = makePlace();
    const { process } = await openSession(place);
    const before = tree(place.workDir);
    process.end();
    await settle();
    expect(tree(place.workDir)).toEqual(before);
  });
});

describe("L7 calls out of order give failed and send no message", () => {
  it("any call but open before open", async () => {
    const place = makePlace();
    const before = tree(place.root);
    const library = fakeLibrary();
    const client = createLibraryClient(clientOptions(place), library.start);
    for (const call of LATER_CALLS)
      expect(await call.make(client), call.name).toStrictEqual(failure("failed"));
    expect(library.started).toHaveLength(0);
    expect(tree(place.root)).toEqual(before);
    // They do not stop a later `open`, whose message is still the first.
    const opening = track(client.open());
    await settle();
    expect(only(library).sent.map(({ id }) => id)).toEqual([1]);
    only(library).answer(success(OPEN.value));
    await settle();
    expect(opening.state()).toStrictEqual(success(OPEN.value));
  });

  it("any call, also open, after open has failed", async () => {
    const session = await duringCall(OPEN, makePlace());
    session.process.answer(failure("unauthorized"));
    await settle();
    expect(session.result.state()).toStrictEqual(failure("unauthorized"));
    await expectEnded(session);
    expect(session.library.started).toHaveLength(1);
  });

  it("any call after open could not open the work folder", async () => {
    const place = makePlace();
    const library = fakeLibrary();
    const options = clientOptions(place, { workDir: `${place.workDir}-missing` });
    const client = createLibraryClient(options, library.start);
    expect(await client.open()).toStrictEqual(failure("work-folder"));
    for (const call of ALL_CALLS)
      expect(await call.make(client), call.name).toStrictEqual(failure("failed"));
    expect(library.started).toHaveLength(0);
  });

  it("a second open, which does not disturb the budget that is open", async () => {
    const { client, library, process } = await openSession(makePlace());
    expect(await client.open()).toStrictEqual(failure("failed"));
    expect(library.started).toHaveLength(1);
    expect(process.sent).toHaveLength(1);
    const next = track(client.sync());
    await settle();
    expect(process.sent.at(-1)).toStrictEqual({ id: 2, call: "sync" });
    process.answer(success(null));
    await settle();
    expect(next.state()).toStrictEqual(success(null));
  });

  for (const call of ALL_CALLS)
    it(`any call during ${call.name}, which still gives its own answer`, async () => {
      const { client, library, process, result } = await duringCall(call, makePlace());
      const before = process.sent.length;
      for (const other of ALL_CALLS)
        expect(await other.make(client), other.name).toStrictEqual(failure("failed"));
      expect(library.started).toHaveLength(1);
      expect(process.sent).toHaveLength(before);
      expect(result.state()).toBe("pending");
      process.answer(success(call.value));
      await settle();
      expect(result.state()).toStrictEqual(success(call.value));
      expect(process.kills()).toBe(0);
      const next = track(client.sync());
      await settle();
      expect(process.sent.at(-1)?.id).toBe(before + 1);
      process.answer(success(null));
      await settle();
      expect(next.state()).toStrictEqual(success(null));
    });

  it("a call made at the same moment as another", async () => {
    const { client, process } = await openSession(makePlace());
    const first = track(client.accounts());
    const second = track(client.sync());
    await settle();
    expect(second.state()).toStrictEqual(failure("failed"));
    expect(first.state()).toBe("pending");
    expect(process.sent.map(({ call }) => call)).toEqual(["open", "accounts"]);
  });

  it("any call after close", async () => {
    const session = await openSession(makePlace());
    expect(await session.client.close()).toStrictEqual(success(null));
    await expectEnded(session);
    expect(session.library.started).toHaveLength(1);
  });
});
