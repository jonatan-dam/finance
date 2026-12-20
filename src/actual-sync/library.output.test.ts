// T054 Library process: no text of the program reaches the app, and no process stays behind
// (src/actual-sync/SPEC.md § The client › Library process; acceptance criteria L13 and L14). The app is a
// process of its own here, so that its whole output can be read and it can be killed.
import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  clientOptions,
  createLibraryClient,
  endAfterTest,
  exists,
  expectOnlyLock,
  failure,
  fakeLibrary,
  installLibraryCleanup,
  OPEN,
  openSession,
  reportOf,
  SECRETS,
  startApp,
  success,
  until,
  untilReceived,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { StandIn } from "../../tests/helpers/library-stand-in.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  LOCK,
  makePlace,
  openAt,
  PATIENCE_MS,
  type Place,
  tree,
} from "../../tests/helpers/work-folder.js";

installLibraryCleanup();

const MARKER = "MARK-output";

/** An app with this stand-in makes one call after `open` and closes; gives its results and its output. */
async function runOnce(config: StandIn, call: "open" | "sync") {
  const place = makePlace();
  const app = await startApp(place, { prints: MARKER, ...config });
  const results = [await app.call("open")];
  if (call === "sync") results.push(await app.call("sync"));
  results.push(await app.call("close"));
  await app.kill(); // the output is complete then
  expectOnlyLock(place);
  return { results, output: app.output() };
}

describe("L13 texts of the program do not reach the app", () => {
  it(
    "what it prints on both outputs is nowhere in the app's output",
    async () => {
      const { results, output } = await runOnce({}, "sync");
      expect(results).toStrictEqual([success(OPEN.value), success(null), success(null)]);
      expect(output).not.toContain(MARKER);
    },
    PATIENCE_MS,
  );

  for (const how of ["throw", "reject", "crash"] as const)
    for (const call of ["open", "sync"] as const)
      it(
        `${how} in ${call} gives failed and nothing else`,
        async () => {
          const steps = { [call]: [{ do: how, text: MARKER }] };
          const { results, output } = await runOnce({ steps }, call);
          expect(results).toStrictEqual([
            ...(call === "sync" ? [success(OPEN.value)] : []),
            failure("failed"),
            success(null),
          ]);
          expect(output).not.toContain(MARKER);
        },
        PATIENCE_MS,
      );

  it(
    "after a function has thrown or rejected, the next call works",
    async () => {
      const steps = {
        accounts: [
          { do: "throw", text: MARKER },
          { do: "reject", text: MARKER },
        ],
      } as const;
      const app = await startApp(makePlace(), { steps });
      await app.call("open");
      expect(await app.call("accounts")).toStrictEqual(failure("failed"));
      expect(await app.call("accounts")).toStrictEqual(failure("failed"));
      expect(await app.call("accounts")).toStrictEqual(success([]));
    },
    PATIENCE_MS,
  );

  it("inspecting the client object shows no option value", async () => {
    vi.useFakeTimers();
    const place = makePlace("MARK-place-");
    const options = clientOptions(place);
    const fresh = createLibraryClient(options, fakeLibrary().start);
    const { client: opened } = await openSession(place);
    for (const client of [fresh, opened]) {
      const shown = [
        inspect(client, { showHidden: true, depth: Infinity, getters: true }),
        JSON.stringify(client),
        ...Object.values(client).map(String),
      ].join("\n");
      for (const value of [...Object.values(SECRETS), place.workDir, place.repoDir])
        expect(shown).not.toContain(value);
      expect(shown).not.toMatch(/mark-/i);
    }
  });
});

describe("L14 no process stays behind", () => {
  /** After the app was killed: the stand-in ends, and the next run leaves only its own folder. */
  async function expectGone(place: Place, pid: number): Promise<void> {
    await until("the stand-in is gone", () => !exists(pid));
    const { path } = openAt(place);
    const left = Object.keys(tree(place.workDir));
    expect(left).toHaveLength(3);
    expect(left).toContain(LOCK);
    expect(left.some((name) => path.endsWith(`/${name}`))).toBe(true);
  }

  for (const [what, steps] of [
    ["an idle stand-in", null],
    ["a stand-in that waits in a call", { sync: [{ do: "wait" }] }],
  ] as const)
    it(
      `${what} ends by itself when the app is killed with SIGKILL`,
      async () => {
        const place = makePlace();
        const app = await startApp(place, steps ? { steps } : {});
        await app.call("open");
        const { pid } = await reportOf(app.client);
        endAfterTest(pid);
        if (steps) {
          app.call("sync").catch(() => undefined); // never answered
          await untilReceived(place, "sync");
        }
        expect(exists(pid)).toBe(true);
        await app.kill();
        await expectGone(place, pid);
      },
      PATIENCE_MS,
    );

  // The time limit is much longer than the test may take, so a timer that is left would fail it.
  const OPENED = success(OPEN.value);
  const REFUSED = failure("unauthorized");
  type Run = {
    readonly after: string;
    readonly steps: StandIn["steps"];
    readonly open: unknown;
    /** The result of a `sync` that has ended, or that `close` interrupts. */
    readonly sync: unknown;
    readonly during?: true;
  };
  const RUNS: readonly Run[] = [
    { after: "a successful run", steps: {}, open: OPENED, sync: success(null) },
    {
      after: "a failed open",
      steps: { open: [{ do: "give", result: REFUSED }] },
      open: REFUSED,
      sync: failure("failed"),
    },
    {
      after: "the process has ended by itself",
      steps: { sync: [{ do: "exit" }] },
      open: OPENED,
      sync: failure("failed"),
    },
    {
      after: "a call that close interrupted",
      steps: { sync: [{ do: "wait" }] },
      open: OPENED,
      sync: failure("failed"),
      during: true,
    },
  ];
  for (const { after, steps = {}, open, sync, during } of RUNS)
    it(
      `an app that has closed its client after ${after} ends by itself`,
      async () => {
        const place = makePlace();
        const app = await startApp(place, { steps });
        expect(await app.call("open")).toStrictEqual(open);
        const syncing = app.call("sync");
        if (during) await untilReceived(place, "sync");
        else await syncing;
        expect(await app.call("close")).toStrictEqual(success(null));
        expect(await syncing).toStrictEqual(sync);
        await app.call("leave");
        let code: number | null | undefined;
        void app.ended.then((c) => (code = c));
        await until("the app has ended", () => code !== undefined);
        expect(code).toBe(0);
      },
      PATIENCE_MS,
    );
});
