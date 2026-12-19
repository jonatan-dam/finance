// T052 Work folder: a lock file that turns up between the check and the creation (src/actual-sync/SPEC.md
// § The client › Work folder, rule 4; second part of acceptance criterion K16). node:fs is wrapped: just
// before the app's first call that could create the lock file, the test puts something at that path.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  installCleanup,
  LOCK,
  makePlace,
  opened,
  openElsewhere,
  optionsOf,
  PATIENCE_MS,
  put,
  startProcess,
  tree,
  without,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder, type WorkFolder, type WorkFolderResult } from "./index.js";

const race = vi.hoisted(() => ({ path: "", act: null as (() => void) | null }));

/** The calls of node:fs that can make a file at a path they are given. */
const CREATING = vi.hoisted(() => [
  "openSync",
  "writeFileSync",
  "appendFileSync",
  "copyFileSync",
  "cpSync",
  "linkSync",
  "renameSync",
]);

vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = { ...real };
  for (const name of CREATING) {
    const call = real[name] as (...args: unknown[]) => unknown;
    wrapped[name] = (...args: unknown[]) => {
      if (race.act && args.includes(race.path)) {
        const { act } = race;
        race.act = null;
        act();
      }
      return call(...args);
    };
  }
  return { ...wrapped, default: wrapped };
});

installCleanup();

beforeEach(() => {
  race.act = null;
});

/** Opens a folder while `act` puts something at the path of the lock file just before its creation. */
function openWhile(
  place: ReturnType<typeof makePlace>,
  act: (lock: string) => void,
): WorkFolderResult<WorkFolder> {
  const lock = join(place.workDir, LOCK);
  race.path = lock;
  race.act = () => {
    expect(existsSync(lock), "the lock file was missing until now").toBe(false);
    act(lock);
  };
  const result = openWorkFolder(optionsOf(place));
  expect(race.act, "the app tried to create the lock file through node:fs").toBeNull();
  return result;
}

describe("K16 the lock file turns up between the check and the creation", {
  timeout: PATIENCE_MS,
}, () => {
  it("a free lock file: ok, and the run has the lock", async () => {
    const place = makePlace();
    const folder = opened(
      openWhile(place, (lock) => {
        writeFileSync(lock, "", { mode: 0o600 });
      }),
    );
    expect(await openElsewhere(place)).toBe("busy");
    expect(folder.remove()).toStrictEqual({ ok: true, value: null });
    expect(readdirSync(place.workDir)).toEqual([LOCK]);
  });

  it("a lock file that another process holds: busy, and nothing is deleted", async () => {
    // The other process locks a file in a directory of its own; moving the file keeps the lock.
    const elsewhere = makePlace();
    const other = await startProcess();
    await other.openFolder(elsewhere);
    const place = makePlace();
    put(place.workDir, { [`${A}/data.txt`]: "invented" });
    const before = tree(place.workDir);
    const result = openWhile(place, (lock) => {
      renameSync(join(elsewhere.workDir, LOCK), lock);
    });
    expect(result).toStrictEqual({ ok: false, error: "busy" });
    expect(without(tree(place.workDir), LOCK)).toEqual(before);
    await other.kill();
    expect(opened(openWorkFolder(optionsOf(place))).remove().ok).toBe(true);
  });

  it.each([
    [
      "a directory",
      (lock: string) => {
        mkdirSync(lock);
      },
    ],
    [
      "a symbolic link to nothing",
      (lock: string) => {
        symlinkSync(`${lock}-target`, lock);
      },
    ],
    [
      "a symbolic link to an empty file",
      (lock: string) => {
        writeFileSync(join(lock, "..", "..", "empty.txt"), "");
        symlinkSync(join("..", "empty.txt"), lock);
      },
    ],
  ])("%s: work-folder, and nothing else is created or deleted", (_what, act) => {
    const place = makePlace();
    put(place.workDir, { [`${A}/data.txt`]: "invented" });
    const before = tree(place.workDir);
    expect(openWhile(place, act)).toStrictEqual({ ok: false, error: "work-folder" });
    expect(without(tree(place.workDir), LOCK)).toEqual(before);
  });
});
