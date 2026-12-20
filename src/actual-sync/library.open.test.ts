// T054 Library process: creating a client and opening (src/actual-sync/SPEC.md § The client › Library process;
// acceptance criteria L2 and L16), with a process in memory and real work directories. That a link with a `*`
// works is tested with a real process, because only there the path reaches the permission model.
import { chmodSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  clientOptions,
  createLibraryClient,
  expectOnlyLock,
  failure,
  fakeLibrary,
  installLibraryCleanup,
  libraryStarter,
  only,
  OPEN,
  openSession,
  probe,
  realClient,
  runFolder,
  SECRETS,
  settle,
  success,
  track,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { ActualClientOptions } from "../../tests/helpers/library-types.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  makePlace,
  openAt,
  PATIENCE_MS,
  type Place,
  put,
  tree,
} from "../../tests/helpers/work-folder.js";

installLibraryCleanup();

describe("L2 createLibraryClient", () => {
  it("opens and starts nothing", () => {
    const place = makePlace();
    const before = tree(place.root);
    const library = fakeLibrary();
    createLibraryClient(clientOptions(place), library.start);
    expect(library.started).toHaveLength(0);
    expect(tree(place.root)).toEqual(before);
  });

  for (const stepTimeoutMs of [0, -1, 1.5, Number.NaN, 2_147_483_648, Number.POSITIVE_INFINITY])
    it(`throws RangeError without any option value for the time limit ${String(stepTimeoutMs)}`, () => {
      const place = makePlace("MARK-place-");
      const options = clientOptions(place, { stepTimeoutMs });
      let thrown: unknown;
      try {
        createLibraryClient(options, fakeLibrary().start);
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(RangeError);
      const { message } = thrown as RangeError;
      expect(message).not.toMatch(/mark-/i);
      // The value as a number of its own, not as a part of a limit such as 2147483647.
      const value = String(stepTimeoutMs).replaceAll(".", String.raw`\.`);
      expect(message).not.toMatch(new RegExp(String.raw`(?<![\w.])${value}(?![\w.])`));
    });

  for (const stepTimeoutMs of [1, 2_147_483_647])
    it(`accepts the time limit ${String(stepTimeoutMs)}`, () => {
      const options = clientOptions(makePlace(), { stepTimeoutMs });
      expect(() => createLibraryClient(options, fakeLibrary().start)).not.toThrow();
    });
});

describe("L2 open", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  for (const encryptionPassword of [SECRETS.encryptionPassword, null])
    it(`starts one process with the new folder and sends it one message (${encryptionPassword === null ? "no" : "a"} password)`, async () => {
      const place = makePlace();
      const library = fakeLibrary();
      const client = createLibraryClient(
        clientOptions(place, { encryptionPassword }),
        library.start,
      );
      const opening = track(client.open());
      await settle();
      const process = only(library);
      const folder = runFolder(place);
      expect(process.folder).toBe(folder);
      expect(process.sent).toStrictEqual([
        {
          id: 1,
          call: "open",
          start: {
            serverUrl: SECRETS.serverUrl,
            budgetId: SECRETS.budgetId,
            apiKey: SECRETS.apiKey,
            encryptionPassword,
            dataDir: folder,
          },
        },
      ]);
      expect(opening.state()).toBe("pending");
      process.answer(success({ serverVersion: "26.12.0" }));
      await settle();
      expect(opening.state()).toStrictEqual(success({ serverVersion: "26.12.0" }));
      expect(library.started).toHaveLength(1);
      expect(process.sent).toHaveLength(1);
      expect(process.kills()).toBe(0);
    });

  it("gives the folder with symbolic links resolved", async () => {
    const place = makePlace();
    const link = join(place.root, "link");
    symlinkSync(place.workDir, link);
    const { process } = await openSession({ ...place, workDir: link });
    expect(process.folder).toBe(runFolder(place));
  });

  const REFUSED: readonly {
    readonly error: string;
    readonly why: string;
    readonly prepare: (place: Place) => Partial<ActualClientOptions>;
  }[] = [
    {
      error: "work-folder",
      why: "the work directory is missing",
      prepare: (place) => ({ workDir: join(place.root, "missing") }),
    },
    {
      error: "busy",
      why: "another run has the work directory",
      prepare: (place) => {
        openAt(place);
        return {};
      },
    },
    {
      error: "cleanup-failed",
      why: "an old folder cannot be deleted",
      prepare: (place) => {
        put(join(place.workDir, A), { "stuck/data.txt": "invented" });
        chmodSync(join(place.workDir, A, "stuck"), 0o500);
        return {};
      },
    },
  ];
  for (const { error, why, prepare } of REFUSED)
    it(`gives ${error} and starts no process when ${why}`, async () => {
      const place = makePlace();
      const options = clientOptions(place, prepare(place));
      const library = fakeLibrary();
      expect(await createLibraryClient(options, library.start).open()).toStrictEqual(
        failure(error),
      );
      expect(library.started).toHaveLength(0);
    });
});

describe("L16 a `*` in the path of the work directory", () => {
  /** A place whose work directory is `path` below the root. */
  function placeAt(path: string): Place {
    const place = makePlace();
    const workDir = join(place.root, path);
    mkdirSync(workDir, { recursive: true, mode: 0o700 });
    return { ...place, workDir };
  }

  const STARS: readonly (readonly [string, () => { real: Place; given: Place }])[] = [
    [
      "in its name",
      () => {
        const real = placeAt("work*dir");
        return { real, given: real };
      },
    ],
    [
      "in the name of a directory above it",
      () => {
        const real = placeAt("above*/work");
        return { real, given: real };
      },
    ],
    [
      "behind a symbolic link without one",
      () => {
        const real = placeAt("work*dir");
        const link = join(real.root, "plain-link");
        symlinkSync(real.workDir, link);
        return { real, given: { ...real, workDir: link } };
      },
    ],
  ];
  for (const [where, make] of STARS)
    it(`${where}: open gives work-folder, starts nothing and leaves the lock free; close gives ok`, async () => {
      const { real, given } = make();
      const library = fakeLibrary();
      const client = createLibraryClient(clientOptions(given), library.start);
      expect(await client.open()).toStrictEqual(failure("work-folder"));
      expect(library.started).toHaveLength(0);
      expectOnlyLock(real);
      openAt(real).remove(); // throws unless the lock is free
      expect(await client.close()).toStrictEqual(success(null));
      expect(library.started).toHaveLength(0);
      expectOnlyLock(real);
    });

  it(
    "in a symbolic link to a directory without one: works, and opens no other path",
    async () => {
      const real = makePlace();
      const link = join(real.root, "link*");
      symlinkSync(real.workDir, link);
      put(real.root, { "link-neighbour.txt": "invented" });
      const client = realClient({ ...real, workDir: link });
      expect(await client.open()).toStrictEqual(success(OPEN.value));
      const path = join(real.root, "link-neighbour.txt");
      expect(await probe(client, { try: "read", path })).toBe("ERR_ACCESS_DENIED");
      expect(await client.close()).toStrictEqual(success(null));
      expectOnlyLock(real);
    },
    PATIENCE_MS,
  );
});

describe("L16 libraryStarter", () => {
  const entry = "/synthetic/program/main.mjs";
  const good = ["/synthetic/one", "/synthetic/two", "/synthetic/three"];
  const BAD: readonly (readonly [string, string])[] = [
    ["empty", ""],
    ["relative", "MARK-relative/main.mjs"],
    ["relative with a dot", "./MARK-relative/main.mjs"],
    ["with a `*` at the end", "/synthetic/MARK-dir/*"],
    ["with a `*` in a name", "/synthetic/MARK*dir/main.mjs"],
  ];

  /** The RangeError that `libraryStarter` itself throws; its message holds no path. */
  function expectRefused(program: Parameters<typeof libraryStarter>[0]): void {
    let thrown: unknown;
    try {
      libraryStarter(program);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(RangeError);
    expect(inspect((thrown as RangeError).message)).not.toMatch(/MARK|synthetic|main\.mjs/);
  }

  for (const [what, path] of BAD) {
    it(`throws RangeError without a path for an entry that is ${what}`, () => {
      expectRefused({ entry: path, readable: good });
    });

    it(`throws RangeError without a path for any one path in readable that is ${what}`, () => {
      for (const at of good.keys()) expectRefused({ entry, readable: good.with(at, path) });
      expectRefused({ entry, readable: [path] });
    });
  }

  it("accepts absolute paths, also when there is nothing there, and no readable path", () => {
    expect(typeof libraryStarter({ entry, readable: good })).toBe("function");
    expect(typeof libraryStarter({ entry, readable: [] })).toBe("function");
  });
});
