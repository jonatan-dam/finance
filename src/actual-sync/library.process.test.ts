// T054 Library process: calls, time limits, the end of the process and `close` with real processes
// (src/actual-sync/SPEC.md § The client › Library process; acceptance criteria L3, L5, L6 and L8). The program
// is a stand-in with invented data. Unless a test is about the time limit, the limit is much longer than the
// test may take, so a call that waited for it would fail the test.
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNTS,
  ENTRIES,
  exists,
  expectOnlyLock,
  failure,
  installLibraryCleanup,
  LATER_CALLS,
  LIBRARY_ERROR_KINDS,
  libraryStarter,
  OPEN,
  openReal,
  realClient,
  received,
  reportOf,
  runFolder,
  SECRETS,
  standIn,
  success,
  track,
  until,
  untilReceived,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { CallName, Step } from "../../tests/helpers/library-stand-in.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, PATIENCE_MS, put, tree } from "../../tests/helpers/work-folder.js";

installLibraryCleanup();

const BUDGET = { "act-001": ENTRIES, "act-002": [] };

describe("L3 calls through a real process", () => {
  it(
    "reach the function with the same name with equal arguments, and give its value",
    async () => {
      const place = makePlace();
      const client = await openReal(place, { accounts: ACCOUNTS, entries: BUDGET });
      for (const call of LATER_CALLS)
        expect(await call.make(client), call.name).toStrictEqual(success(call.value));
      const { serverUrl, budgetId, apiKey, encryptionPassword } = SECRETS;
      const start = { serverUrl, budgetId, apiKey, encryptionPassword, dataDir: runFolder(place) };
      expect(received(place)).toStrictEqual([
        { call: "open", args: [start] },
        ...LATER_CALLS.map(({ name, args }) => ({ call: name, args })),
      ]);
    },
    PATIENCE_MS,
  );

  it(
    "pass on every error kind for each call but open, and the next call works",
    async () => {
      const steps = LIBRARY_ERROR_KINDS.map(
        (kind): Step => ({ do: "give", result: failure(kind) }),
      );
      const all = Object.fromEntries(LATER_CALLS.map(({ name }) => [name, steps]));
      const client = await openReal(makePlace(), {
        accounts: ACCOUNTS,
        entries: BUDGET,
        steps: all,
      });
      for (const call of LATER_CALLS) {
        for (const kind of LIBRARY_ERROR_KINDS)
          expect(await call.make(client), `${call.name} ${kind}`).toStrictEqual(failure(kind));
        expect(await call.make(client), call.name).toStrictEqual(success(call.value));
      }
    },
    PATIENCE_MS,
  );

  it(
    "pass on every error kind for open",
    async () => {
      await Promise.all(
        LIBRARY_ERROR_KINDS.map(async (kind) => {
          const place = makePlace();
          const result = failure(kind);
          const client = realClient(
            place,
            standIn(place, { steps: { open: [{ do: "give", result }] } }),
          );
          expect(await client.open()).toStrictEqual(result);
          expect(await client.close()).toStrictEqual(success(null));
          expectOnlyLock(place);
        }),
      );
    },
    PATIENCE_MS,
  );
});

describe("L5 a real process in an endless synchronous loop", () => {
  it(
    "during open: timeout when the limit has passed, and the process is ended",
    async () => {
      const place = makePlace();
      const program = standIn(place, { steps: { open: [{ do: "loop" }] } });
      const client = realClient(place, program, { stepTimeoutMs: 1_500 });
      const started = performance.now();
      const opening = client.open();
      await untilReceived(place, "open");
      expect(await opening).toStrictEqual(failure("timeout"));
      expect(performance.now() - started).toBeGreaterThanOrEqual(1_490);
      expect(await client.sync()).toStrictEqual(failure("failed"));
      expect(await client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    },
    PATIENCE_MS,
  );

  it(
    "during a later call: the same",
    async () => {
      const place = makePlace();
      const client = await openReal(
        place,
        { steps: { sync: [{ do: "loop" }] } },
        { stepTimeoutMs: 3_000 },
      );
      const { pid } = await reportOf(client);
      const started = performance.now();
      expect(await client.sync()).toStrictEqual(failure("timeout"));
      expect(performance.now() - started).toBeGreaterThanOrEqual(2_990);
      await until("the process is gone", () => !exists(pid));
      expect(await client.accounts()).toStrictEqual(failure("failed"));
      expect(await client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    },
    PATIENCE_MS,
  );
});

describe("L6 a real process that ends by itself", () => {
  const ENDS: readonly Step[] = [
    { do: "exit" },
    { do: "crash", text: "invented crash" },
    { do: "kill" },
  ];
  for (const step of ENDS)
    for (const name of ["open", "entries"] satisfies CallName[])
      it(
        `${step.do} during ${name}: failed without waiting for the limit; close removes the folder`,
        async () => {
          const place = makePlace();
          const client = realClient(
            place,
            standIn(place, { entries: BUDGET, steps: { [name]: [step] } }),
          );
          const opening = await client.open();
          expect(opening).toStrictEqual(name === "open" ? failure("failed") : success(OPEN.value));
          expect(await client.entries("act-001")).toStrictEqual(failure("failed"));
          expect(await client.sync()).toStrictEqual(failure("failed"));
          runFolder(place); // still there
          expect(await client.close()).toStrictEqual(success(null));
          expectOnlyLock(place);
        },
        PATIENCE_MS,
      );

  it(
    "between two calls: the next one gives failed; close removes the folder",
    async () => {
      const place = makePlace();
      const client = await openReal(place, { steps: { sync: [{ do: "answer-then-exit" }] } });
      const { pid } = await reportOf(client);
      expect(await client.sync()).toStrictEqual(success(null));
      await until("the process is gone", () => !exists(pid));
      expect(await client.accounts()).toStrictEqual(failure("failed"));
      expect(await client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    },
    PATIENCE_MS,
  );

  it(
    "open gives failed when the program file does not exist",
    async () => {
      const place = makePlace();
      const { readable } = standIn(place);
      const client = realClient(place, { entry: join(place.root, "program/none.mjs"), readable });
      expect(await client.open()).toStrictEqual(failure("failed"));
      expect(await client.close()).toStrictEqual(success(null));
      expectOnlyLock(place);
    },
    PATIENCE_MS,
  );

  for (const [why, folderOf] of [
    ["does not exist", (folder: string) => join(folder, "missing")],
    ["is not a valid path", (folder: string) => `${folder}\0`],
  ] as const)
    it(
      `a process that cannot be started, because its folder ${why}, is gone at once and never throws`,
      async () => {
        const place = makePlace();
        const messages: unknown[] = [];
        const process = libraryStarter(standIn(place))(folderOf(place.workDir), (message) => {
          messages.push(message);
        });
        process.send({ id: 1, call: "sync" });
        await process.gone;
        process.send({ id: 2, call: "sync" });
        process.kill();
        process.kill();
        expect(messages).toEqual([]);
      },
      PATIENCE_MS,
    );

  it(
    "a process that is gone drops messages, and kill can be called again",
    async () => {
      const place = makePlace();
      const process = libraryStarter(standIn(place))(place.workDir, () => undefined);
      const gone = track(process.gone);
      expect(gone.state()).toBe("pending");
      process.kill();
      process.send({ id: 1, call: "sync" });
      process.kill();
      await process.gone;
      process.send({ id: 2, call: "sync" });
      process.kill();
    },
    PATIENCE_MS,
  );
});

describe("L8 close with a real process", () => {
  type Situation = {
    readonly after: string;
    readonly steps: Readonly<Partial<Record<CallName, readonly Step[]>>>;
    /** The result of the `sync` before `close`. */
    readonly sync: unknown;
  };
  const SITUATIONS: readonly Situation[] = [
    { after: "a successful run", steps: {}, sync: success(null) },
    {
      after: "a wrong message",
      steps: { sync: [{ do: "give", result: success("wrong") }] },
      sync: failure("invalid-response"),
    },
    { after: "a timeout", steps: { sync: [{ do: "wait" }] }, sync: failure("timeout") },
  ];
  for (const { after, steps, sync } of SITUATIONS)
    it(
      `after ${after}, with a process that keeps writing files and ignores SIGTERM: nothing is left`,
      async () => {
        const place = makePlace();
        const limit = after === "a timeout" ? { stepTimeoutMs: 3_000 } : {};
        const client = await openReal(place, { stubborn: true, steps }, limit);
        const { pid } = await reportOf(client);
        await until("it has written files", () => Object.keys(tree(place.workDir)).length > 10);
        expect(await client.sync()).toStrictEqual(sync);
        expect(await client.close()).toStrictEqual(success(null));
        expect(exists(pid)).toBe(false);
        expectOnlyLock(place);
      },
      PATIENCE_MS,
    );

  it(
    "during a call: that call gives failed, and nothing is left",
    async () => {
      const place = makePlace();
      const client = await openReal(place, { steps: { sync: [{ do: "wait" }] } });
      const { pid } = await reportOf(client);
      const syncing = client.sync();
      await untilReceived(place, "sync");
      expect(await client.close()).toStrictEqual(success(null));
      expect(await syncing).toStrictEqual(failure("failed"));
      expect(exists(pid)).toBe(false);
      expectOnlyLock(place);
    },
    PATIENCE_MS,
  );

  it(
    "gives cleanup-failed when an item cannot be deleted",
    async () => {
      const place = makePlace();
      const client = await openReal(place);
      const { pid } = await reportOf(client);
      const folder = runFolder(place);
      put(folder, { "stuck/data.txt": "invented" });
      chmodSync(join(folder, "stuck"), 0o500);
      expect(await client.close()).toStrictEqual(failure("cleanup-failed"));
      expect(exists(pid)).toBe(false);
    },
    PATIENCE_MS,
  );
});
