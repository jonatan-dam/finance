// T052 Work folder: results and output (src/actual-sync/SPEC.md § The client › Work folder; acceptance
// criterion K13): synchronous results, removing in an `exit` handler, and no path or content in a failure or
// on the standard output and the standard error.
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  installCleanup,
  LOCK,
  makePlace,
  openAt,
  optionsOf,
  PATIENCE_MS,
  type Place,
  put,
  startProcess,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder, type WorkFolderOptions } from "./index.js";

installCleanup();

const MARKER = "MARKER-7f3a-";

/** Leaves `dir` with a directory that cannot be emptied; the marker is in every name and content. */
function putStuck(dir: string): void {
  put(dir, { [`${MARKER}stuck/${MARKER}data.txt`]: MARKER, [`${MARKER}.txt`]: MARKER });
  chmodSync(join(dir, `${MARKER}stuck`), 0o500);
}

type Failure = {
  readonly name: string;
  readonly error: string;
  readonly prepare: (place: Place) => Partial<WorkFolderOptions>;
};

const FAILURES: readonly Failure[] = [
  {
    name: "a missing work directory",
    error: "work-folder",
    prepare: (place) => ({ workDir: join(place.root, `${MARKER}missing`) }),
  },
  {
    name: "a NUL character in the path",
    error: "work-folder",
    prepare: (place) => ({ workDir: `${place.workDir}\0${MARKER}` }),
  },
  {
    name: "a missing repository",
    error: "work-folder",
    prepare: (place) => ({ repoDir: join(place.root, `${MARKER}missing`) }),
  },
  {
    name: "a lock file that is not a database",
    error: "work-folder",
    prepare: (place) => {
      put(place.workDir, { [LOCK]: `${MARKER}\n`.repeat(100) });
      return {};
    },
  },
  {
    name: "a leftover that cannot be deleted",
    error: "cleanup-failed",
    prepare: (place) => {
      putStuck(join(place.workDir, A));
      return {};
    },
  },
];

/** Expects a plain failure: not a promise, and nothing but `ok` and `error`, hidden keys included. */
function expectPlain(result: object, error: string): void {
  expect(result).toStrictEqual({ ok: false, error });
  expect(Reflect.ownKeys(result).sort()).toEqual(["error", "ok"]);
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
}

describe("K13 results are returned directly and say nothing but the kind", () => {
  it("openWorkFolder and remove return plain values, not promises", () => {
    const place = makePlace();
    const result = openWorkFolder(optionsOf(place));
    expect(result).not.toBeInstanceOf(Promise);
    if (!result.ok) throw new Error(`expected an open work folder, got "${result.error}"`);
    expect(existsSync(result.value.path)).toBe(true);
    const removed = result.value.remove();
    expect(removed).toStrictEqual({ ok: true, value: null });
    expect(existsSync(result.value.path)).toBe(false);
  });

  it.each(FAILURES)("$name: only ok and error", ({ error, prepare }) => {
    const place = makePlace(MARKER);
    const options = { ...optionsOf(place), ...prepare(place) };
    expectPlain(openWorkFolder(options), error);
  });

  it("busy, and remove that cannot delete everything: only ok and error", () => {
    const place = makePlace(MARKER);
    const folder = openAt(place);
    expectPlain(openWorkFolder(optionsOf(place)), "busy");
    putStuck(folder.path);
    expectPlain(folder.remove(), "cleanup-failed");
    expectPlain(folder.remove(), "cleanup-failed");
  });
});

describe("K13 in a process of its own", { timeout: PATIENCE_MS }, () => {
  it("remove in an exit handler deletes the folder", async () => {
    const place = makePlace();
    const other = await startProcess();
    const path = await other.openFolder(place);
    put(path, { "budget/data.txt": "invented" });
    expect(await other.ask({ do: "remove-at-exit", path })).toEqual({ ok: true });
    expect(existsSync(join(path, "budget/data.txt"))).toBe(true);
    await other.exit();
    expect(existsSync(path)).toBe(false);
    expect(openAt(place).remove().ok).toBe(true);
  });

  it("nothing is printed, whether opening and removing succeed or fail", async () => {
    const other = await startProcess();
    for (const { error, prepare } of FAILURES) {
      const place = makePlace(MARKER);
      const options = { ...optionsOf(place), ...prepare(place) };
      expect(await other.ask({ do: "open", options })).toEqual({ ok: false, error });
    }
    const place = makePlace(MARKER);
    const first = await other.openFolder(place);
    const busy = await other.ask({ do: "open", options: optionsOf(place) });
    expect(busy).toEqual({ ok: false, error: "busy" });
    expect(await other.ask({ do: "remove", path: first })).toEqual({ ok: true });
    const second = await other.openFolder(place);
    putStuck(second);
    const failed = await other.ask({ do: "remove", path: second });
    expect(failed).toEqual({ ok: false, error: "cleanup-failed" });
    await other.exit();
    // Stronger than the marker alone: the SPEC says that both functions never print anything.
    expect(other.output).toEqual({ out: "", err: "" });
  });
});
