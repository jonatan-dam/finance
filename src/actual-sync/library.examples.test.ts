// T054 Library process: the synthetic examples V1 to V6 (src/actual-sync/SPEC.md § Synthetic examples,
// Library process examples; acceptance criterion L15), with `runPush`, real processes and a stand-in that
// keeps synthetic entries in memory. Inputs and results are in fixtures/actual-sync/library-examples.json.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { account, PUSH, STARTING_BALANCE } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { booked, entry } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  createLibraryClient,
  expectOnlyLock,
  installLibraryCleanup,
  libraryStarter,
  runFolder,
  standIn,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { BUDGET_FILE, type StandIn } from "../../tests/helpers/library-stand-in.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { ActualClientOptions, StartLibrary } from "../../tests/helpers/library-types.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { makePlace, optionsOf, PATIENCE_MS, type Place } from "../../tests/helpers/work-folder.js";
import { type ActualClient, type ActualEntry, type PushRun, runPush } from "./index.js";

type Example = {
  readonly id: string;
  readonly title: string;
  readonly stepTimeoutMs?: number;
  readonly workDirName?: string;
  readonly entries: Readonly<Record<string, readonly ("start" | Partial<ActualEntry>)[]>>;
  readonly steps: NonNullable<StandIn["steps"]>;
  readonly expected: PushRun;
  /** The result of a second run, on the entries that the first one left. */
  readonly expectedAgain?: PushRun;
};

const FIXTURE = readJson("fixtures/actual-sync/library-examples.json") as unknown as {
  readonly options: Omit<ActualClientOptions, "workDir" | "repoDir">;
  readonly firstMessages: {
    readonly toLibrary: readonly [{ readonly start: object }, unknown];
    readonly fromLibrary: readonly unknown[];
  };
  readonly examples: readonly Example[];
};

if (FIXTURE.examples.map(({ id }) => id).join() !== "V1,V2,V3,V4,V5,V6")
  throw new Error("the fixture must hold V1 to V6");

installLibraryCleanup();

type Entries = Readonly<Record<string, readonly ActualEntry[]>>;

type Outcome = {
  readonly run: PushRun;
  /** The messages in both directions, and the work folder. */
  readonly sent: readonly unknown[];
  readonly got: readonly unknown[];
  readonly folder: string | null;
  /** What the stand-in had on its server at the last `sync`; null without one. */
  readonly budget: () => Entries | null;
};

/** One push of acc-001 with a new client and a new stand-in. */
async function push(
  x: Example,
  place: Place,
  entries: Entries,
  pushed: readonly string[],
): Promise<Outcome> {
  const sent: unknown[] = [];
  const got: unknown[] = [];
  let folder: string | null = null;
  let budget: Entries | null = null;
  const starter = libraryStarter(standIn(place, { entries, steps: x.steps }));
  const start: StartLibrary = (path, onMessage) => {
    folder = path;
    const process = starter(path, (message) => {
      got.push(message);
      onMessage(message);
    });
    return {
      send: (message) => {
        sent.push(message);
        process.send(message);
      },
      kill: () => {
        process.kill();
      },
      gone: process.gone,
    };
  };
  const client = createLibraryClient(
    {
      ...FIXTURE.options,
      ...optionsOf(place),
      stepTimeoutMs: x.stepTimeoutMs ?? FIXTURE.options.stepTimeoutMs,
    },
    start,
  );
  const reading: ActualClient = {
    open: () => client.open(),
    accounts: () => client.accounts(),
    entries: (id) => client.entries(id),
    create: (id, creates) => client.create(id, creates),
    update: (update) => client.update(update),
    remove: (removed) => client.remove(removed),
    sync: () => client.sync(),
    // The stand-in's entries are in the work folder, so they are read just before it is removed.
    close: () => {
      if (x.expectedAgain) {
        const file = join(runFolder(place), BUDGET_FILE);
        try {
          budget = JSON.parse(readFileSync(file, "utf8")) as Entries;
        } catch {
          // no `sync` in this run
        }
      }
      return client.close();
    },
  };
  const run = await runPush(reading, [account(1, [booked()], pushed)], PUSH);
  return { run, sent, got, folder, budget: () => budget };
}

const entriesOf = (x: Example): Entries =>
  Object.fromEntries(
    Object.entries(x.entries).map(([id, es]) => [
      id,
      es.map((e) => (e === "start" ? STARTING_BALANCE : entry(e))),
    ]),
  );

function placeOf(x: Example): Place {
  const place = makePlace();
  if (x.workDirName === undefined) return place;
  const workDir = join(place.root, x.workDirName);
  mkdirSync(workDir, { mode: 0o700 });
  return { ...place, workDir };
}

describe("L15 every Library process example of the SPEC", () => {
  for (const x of FIXTURE.examples)
    it(
      `${x.id} ${x.title}`,
      async () => {
        const place = placeOf(x);
        const first = await push(x, place, entriesOf(x), []);
        expect(first.run).toStrictEqual(x.expected);
        expectOnlyLock(place);
        if (x.expectedAgain === undefined) return;

        const kept = first.budget();
        if (kept === null) expect.fail("the first run did not sync");
        const second = await push(x, place, kept, ["r1"]);
        expect(second.run).toStrictEqual(x.expectedAgain);
        expectOnlyLock(place);
      },
      PATIENCE_MS,
    );

  it(
    "the first two messages of V1 and their answers",
    async () => {
      const [v1] = FIXTURE.examples;
      if (v1 === undefined) throw new Error("no V1");
      const { sent, got, folder } = await push(v1, makePlace(), entriesOf(v1), []);
      const [open, accounts] = FIXTURE.firstMessages.toLibrary;
      expect(sent.slice(0, 2)).toStrictEqual([
        { ...open, start: { ...open.start, dataDir: folder } },
        accounts,
      ]);
      expect(got.slice(0, 2)).toStrictEqual(FIXTURE.firstMessages.fromLibrary);
    },
    PATIENCE_MS,
  );
});
