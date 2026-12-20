// T054 Library process: `close` (src/actual-sync/SPEC.md § The client › Library process, "Closing"; acceptance
// criteria L8, L9 and L10), with a process in memory and fake timers. library.process.test.ts repeats the
// main cases with real processes.
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_CALLS,
  type CallCase,
  clientOptions,
  createLibraryClient,
  duringCall,
  expectOnlyLock,
  failure,
  fakeLibrary,
  installLibraryCleanup,
  LIMIT_MS,
  OPEN,
  openSession,
  pass,
  type Session,
  settle,
  success,
  track,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  makePlace,
  openAt,
  optionsOf,
  type Place,
  put,
  tree,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder } from "./index.js";

installLibraryCleanup();
beforeEach(() => {
  vi.useFakeTimers();
});

/** Puts a directory in the folder that cannot be emptied; gives the function that frees it. */
function putStuck(folder: string): () => void {
  put(folder, { "stuck/data.txt": "invented" });
  chmodSync(join(folder, "stuck"), 0o500);
  return () => {
    chmodSync(join(folder, "stuck"), 0o700);
  };
}

const SYNC = ALL_CALLS.find(({ name }) => name === "sync") ?? OPEN;

/** Situations in which `close` is called. The process outlives SIGKILL until `end`. */
const SITUATIONS: readonly (readonly [string, (place: Place) => Promise<Session>])[] = [
  ["a successful open", (place) => openSession(place, true)],
  [
    "a failed open",
    async (place) => {
      const session = await duringCall(OPEN, place, true);
      session.process.answer(failure("unauthorized"));
      await settle();
      return session;
    },
  ],
  [
    "a timeout",
    async (place) => {
      const session = await duringCall(SYNC, place, true);
      await pass(LIMIT_MS);
      return session;
    },
  ],
  [
    "a wrong message",
    async (place) => {
      const session = await duringCall(SYNC, place, true);
      session.process.say("wrong");
      await settle();
      return session;
    },
  ],
];

describe("L8 close", () => {
  for (const [after, prepare] of SITUATIONS) {
    it(`after ${after}: ends the process and removes the folder only when it is gone`, async () => {
      const place = makePlace();
      const { client, process } = await prepare(place);
      put(process.folder, { "budget/data.txt": "invented" });
      const closing = track(client.close());
      await settle();
      expect(process.kills()).toBeGreaterThan(0);
      await pass(LIMIT_MS - 1);
      expect(closing.state()).toBe("pending");
      expect(existsSync(join(process.folder, "budget/data.txt"))).toBe(true);
      process.end();
      await settle();
      expect(closing.state()).toStrictEqual(success(null));
      expectOnlyLock(place);
      openAt(place).remove(); // throws unless the lock is free
    });

    it(`after ${after}: gives cleanup-failed when an item cannot be deleted`, async () => {
      const place = makePlace();
      const { client, process } = await prepare(place);
      putStuck(process.folder);
      const closing = track(client.close());
      process.end();
      await settle();
      expect(closing.state()).toStrictEqual(failure("cleanup-failed"));
      expect(existsSync(join(process.folder, "stuck/data.txt"))).toBe(true);
      // The lock is free: the next run gets as far as the old folder.
      expect(openWorkFolder(optionsOf(place))).toStrictEqual(failure("cleanup-failed"));
    });
  }

  it("sends no message to the process", async () => {
    const { client, process } = await openSession(makePlace(), true);
    void client.close();
    await settle();
    expect(process.sent).toHaveLength(1);
  });
});

describe("L9 close during another call", () => {
  for (const call of ALL_CALLS)
    it(`${call.name} gives failed first, then close ends as always`, async () => {
      const place = makePlace();
      const { client, process, result } = await duringCall(call, place, true);
      const sent = process.sent.length;
      const closing = track(client.close());
      await settle();
      expect(result.state()).toStrictEqual(failure("failed"));
      expect(closing.state()).toBe("pending");
      expect(process.kills()).toBeGreaterThan(0);
      process.answer(success(call.value)); // too late
      process.end();
      await settle();
      expect(result.state()).toStrictEqual(failure("failed"));
      expect(closing.state()).toStrictEqual(success(null));
      expect(process.sent).toHaveLength(sent);
      expectOnlyLock(place);
    });

  it("the other call gives its result before close does, also when the process ends at once", async () => {
    for (const call of ALL_CALLS) {
      const session = await openOrNew(call);
      const order: string[] = [];
      const other = call.make(session.client).then((result) => {
        order.push("call");
        return result;
      });
      const closing = session.client.close().then((result) => {
        order.push("close");
        return result;
      });
      await settle();
      expect(await other, call.name).toStrictEqual(failure("failed"));
      expect(await closing, call.name).toStrictEqual(success(null));
      expect(order, call.name).toEqual(["call", "close"]);
      for (const process of session.library.started) expect(process.exists()).toBe(false);
      expectOnlyLock(session.place);
    }
  });

  /** A client on which `call` can be made next. */
  async function openOrNew(call: CallCase) {
    const place = makePlace();
    if (call !== OPEN) return { place, ...(await openSession(place)) };
    const library = fakeLibrary();
    return { place, library, client: createLibraryClient(clientOptions(place), library.start) };
  }
});

describe("L9 close twice", () => {
  it("gives the same result, not earlier than the first, and ends the process once", async () => {
    const place = makePlace();
    const { client, process } = await openSession(place, true);
    const first = track(client.close());
    await settle();
    const kills = process.kills();
    expect(kills).toBeGreaterThan(0);
    const second = track(client.close());
    await settle();
    expect([first.state(), second.state()]).toEqual(["pending", "pending"]);
    process.end();
    await settle();
    expect(first.state()).toStrictEqual(success(null));
    expect(second.state()).toStrictEqual(success(null));
    expect(await client.close()).toStrictEqual(success(null));
    expect(process.kills()).toBe(kills);
  });

  it("removes the folder once: what is at its path afterwards stays", async () => {
    const place = makePlace();
    const { client, process } = await openSession(place);
    expect(await client.close()).toStrictEqual(success(null));
    put(process.folder, { "later.txt": "invented" });
    const before = tree(place.workDir);
    expect(await client.close()).toStrictEqual(success(null));
    expect(tree(place.workDir)).toEqual(before);
  });

  it("gives cleanup-failed again, also when the item could be deleted by then", async () => {
    const { client, process } = await openSession(makePlace());
    const free = putStuck(process.folder);
    expect(await client.close()).toStrictEqual(failure("cleanup-failed"));
    free();
    expect(await client.close()).toStrictEqual(failure("cleanup-failed"));
  });
});

describe("L9 close without an open work folder gives ok and changes nothing", () => {
  it("before open; open after it gives failed and starts nothing", async () => {
    const place = makePlace();
    const before = tree(place.root);
    const library = fakeLibrary();
    const client = createLibraryClient(clientOptions(place), library.start);
    expect(await client.close()).toStrictEqual(success(null));
    for (const call of ALL_CALLS)
      expect(await call.make(client), call.name).toStrictEqual(failure("failed"));
    expect(await client.close()).toStrictEqual(success(null));
    expect(library.started).toHaveLength(0);
    expect(tree(place.root)).toEqual(before);
  });

  it("after open gave busy; the other run keeps its folder and its lock", async () => {
    const place = makePlace();
    const other = openAt(place);
    put(other.path, { "data.txt": "invented" });
    const before = tree(place.root);
    const library = fakeLibrary();
    const client = createLibraryClient(clientOptions(place), library.start);
    expect(await client.open()).toStrictEqual(failure("busy"));
    expect(await client.close()).toStrictEqual(success(null));
    expect(await client.open()).toStrictEqual(failure("failed"));
    expect(library.started).toHaveLength(0);
    expect(tree(place.root)).toEqual(before);
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(failure("busy"));
  });
});

describe("L10 a process that does not go away", () => {
  for (const [after, prepare] of SITUATIONS)
    it(`after ${after}: close gives timeout at the limit, and the folder is removed when the process is gone`, async () => {
      const place = makePlace();
      const { client, process } = await prepare(place);
      const closing = track(client.close());
      await pass(LIMIT_MS - 1);
      expect(closing.state()).toBe("pending");
      await pass(1);
      expect(closing.state()).toStrictEqual(failure("timeout"));
      expect(existsSync(process.folder)).toBe(true);
      expect(openWorkFolder(optionsOf(place))).toStrictEqual(failure("busy"));

      process.end();
      await settle();
      expectOnlyLock(place);
      openAt(place).remove(); // throws unless the lock is free
      // A later close still gives what the first one gave.
      expect(await client.close()).toStrictEqual(failure("timeout"));
    });
});
