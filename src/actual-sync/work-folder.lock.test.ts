// T052 Work folder: the lock (src/actual-sync/SPEC.md § The client › Work folder, rule 4, "Simultaneous
// starts" and "Keeping the lock"; acceptance criteria K6, K7, K10, K15 and the first part of K16). The lock
// file that turns up between the check and the creation (second part of K16) is in work-folder.race.test.ts.
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withNamedPipe } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  B,
  installCleanup,
  LOCK,
  makePlace,
  openAt,
  openElsewhere,
  optionsOf,
  PATIENCE_MS,
  type Place,
  put,
  RUN_NAME,
  startProcess,
  tree,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder } from "./index.js";

installCleanup();

const BUSY = { ok: false, error: "busy" };
const REFUSED = { ok: false, error: "work-folder" };
const REMOVED = { ok: true, value: null };

const runFolders = (place: Place) =>
  readdirSync(place.workDir).filter((name) => RUN_NAME.test(name));

describe("K6 while a folder is open, others get busy", { timeout: PATIENCE_MS }, () => {
  it("in the same process and then in another one; nothing changes until remove, which frees the lock", async () => {
    const place = makePlace();
    const folder = openAt(place);
    // A folder of a crashed run as well: whoever does not have the lock must not delete it.
    put(place.workDir, { [`${A}/data.txt`]: "invented" });
    put(folder.path, { "budget/data.txt": "invented", "empty/": "" });
    const before = tree(place.workDir);

    expect(openWorkFolder(optionsOf(place))).toStrictEqual(BUSY);
    expect(tree(place.workDir)).toEqual(before);
    // The refused attempt in this process must not have dropped the lock.
    expect(await openElsewhere(place)).toBe("busy");
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(BUSY);
    expect(await openElsewhere(place)).toBe("busy");
    expect(tree(place.workDir)).toEqual(before);

    expect(folder.remove()).toStrictEqual(REMOVED);
    expect(openAt(place).remove()).toStrictEqual(REMOVED);
    expect(await openElsewhere(place)).toBe("ok");
  });

  it("when another process has the folder, this one gets busy until that process calls remove", async () => {
    const place = makePlace();
    const other = await startProcess();
    const path = await other.openFolder(place);
    put(path, { "data.txt": "invented" });
    const before = tree(place.workDir);
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(BUSY);
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(BUSY);
    expect(tree(place.workDir)).toEqual(before);
    expect(await other.ask({ do: "remove", path })).toEqual({ ok: true });
    expect(openAt(place).remove()).toStrictEqual(REMOVED);
  });

  it("the lock is found through a symbolic link to the work directory too", () => {
    const place = makePlace();
    const link = join(place.root, "link");
    symlinkSync(place.workDir, link);
    const folder = openAt(place);
    expect(openWorkFolder({ ...optionsOf(place), workDir: link })).toStrictEqual(BUSY);
    expect(folder.remove()).toStrictEqual(REMOVED);
  });

  it("another work directory has a lock of its own", () => {
    const first = openAt(makePlace());
    const second = openAt(makePlace());
    expect(first.remove()).toStrictEqual(REMOVED);
    expect(second.remove()).toStrictEqual(REMOVED);
  });
});

describe("K7 a process with an open folder is killed", { timeout: PATIENCE_MS }, () => {
  it("after SIGKILL the next openWorkFolder succeeds, and the old folder with its files is gone", async () => {
    const place = makePlace();
    const other = await startProcess();
    const path = await other.openFolder(place);
    put(path, { "budget/data.txt": "invented", "data.txt": "invented" });
    await other.kill();
    expect(existsSync(join(path, "budget/data.txt"))).toBe(true);
    const folder = openAt(place);
    expect(existsSync(path)).toBe(false);
    expect(readdirSync(place.workDir).sort()).toEqual(
      [LOCK, folder.path.slice(place.workDir.length + 1)].sort(),
    );
    expect(folder.remove()).toStrictEqual(REMOVED);
  });
});

describe("K10 anything but a usable lock file gives work-folder at once, and nothing is deleted", () => {
  /** A place with leftovers that must stay, and the path of the lock file. */
  function withLeftovers(): { place: Place; lock: string } {
    const place = makePlace();
    put(place.workDir, { [`${A}/data.txt`]: "invented", [`${B}/`]: "" });
    return { place, lock: join(place.workDir, LOCK) };
  }

  function expectRefused(place: Place): void {
    const before = tree(place.root);
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(REFUSED);
    expect(tree(place.root)).toEqual(before);
  }

  it("a directory, empty or not", () => {
    const { place, lock } = withLeftovers();
    put(lock, {});
    expectRefused(place);
    put(lock, { "data.txt": "invented" });
    expectRefused(place);
  });

  it("a symbolic link to an empty file", () => {
    const { place, lock } = withLeftovers();
    put(place.root, { "empty.txt": "" });
    symlinkSync(join(place.root, "empty.txt"), lock);
    expectRefused(place);
  });

  it("a symbolic link to nothing, whose target is not created", () => {
    const { place, lock } = withLeftovers();
    symlinkSync(join(place.root, "missing.txt"), lock);
    expectRefused(place);
    expect(existsSync(join(place.root, "missing.txt"))).toBe(false);
  });

  it("a named pipe, without waiting for it", () => {
    const { place, lock } = withLeftovers();
    withNamedPipe(lock, () => {
      expectRefused(place);
    });
  });

  it.each([
    ["short", "invented notes\n"],
    ["long", "invented notes\n".repeat(1_000)],
  ])("a %s text file that is not a database", (_size, text) => {
    const { place, lock } = withLeftovers();
    put(place.workDir, { [LOCK]: text });
    expectRefused(place);
    expect(readFileSync(lock, "utf8")).toBe(text);
  });
});

describe("invariant: a lock file that cannot be written", { timeout: PATIENCE_MS }, () => {
  // SQLite opens such a file for reading only and then gives no exclusive lock, without an error.
  it.each([0o400, 0o000])("with mode %o never lets two runs have a folder", async (mode) => {
    const place = makePlace();
    put(place.workDir, { [LOCK]: "" });
    chmodSync(join(place.workDir, LOCK), mode);
    const first = openWorkFolder(optionsOf(place));
    const second = openWorkFolder(optionsOf(place));
    const third = await openElsewhere(place);
    const got = [first.ok, second.ok, third === "ok"].filter(Boolean);
    expect(got.length).toBeLessThanOrEqual(1);
    for (const result of [first, second])
      if (!result.ok) expect(["work-folder", "busy"]).toContain(result.error);
    expect(["ok", "work-folder", "busy"]).toContain(third);
  });
});

describe("K15 a lost reference does not release the lock", { timeout: PATIENCE_MS }, () => {
  it("after a forced garbage collection others still get busy; after the process has ended, opening succeeds", async () => {
    const place = makePlace();
    const other = await startProcess();
    const reply = await other.ask({ do: "open-and-forget", options: optionsOf(place) });
    if (!("ok" in reply) || !reply.ok || reply.path === undefined)
      throw new Error(`expected an open work folder, got ${JSON.stringify(reply)}`);
    put(reply.path, { "budget/data.txt": "invented" });
    const before = tree(place.workDir);

    expect(await other.ask({ do: "collect-garbage" })).toEqual({ ok: true });
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(BUSY);
    expect(await other.ask({ do: "open", options: optionsOf(place) })).toEqual(BUSY);
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(BUSY);
    expect(tree(place.workDir)).toEqual(before);

    await other.exit();
    const folder = openAt(place);
    expect(existsSync(reply.path)).toBe(false);
    expect(folder.remove()).toStrictEqual(REMOVED);
  });
});

describe("K16 several processes open at the same moment", { timeout: 2 * PATIENCE_MS }, () => {
  const PROCESSES = 6;
  const ROUNDS = 25;

  it("without a lock file at the start, each gets ok or busy, at most one ok, and opening succeeds afterwards", async () => {
    const others = await Promise.all(Array.from({ length: PROCESSES }, () => startProcess()));
    const places: Place[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      const place = makePlace();
      places.push(place);
      const at = Date.now() + 15;
      const replies = await Promise.all(
        others.map((other) => other.ask({ do: "open", options: optionsOf(place), at })),
      );
      // Nobody calls remove, so a folder that one of them got is still open here.
      const isOpen = (reply: object) => "ok" in reply && reply.ok === true;
      const open = replies.filter(isOpen);
      const refused = replies.filter((reply) => !isOpen(reply));
      expect(refused).toEqual(refused.map(() => BUSY));
      expect(open.length).toBeLessThanOrEqual(1);
      expect(runFolders(place)).toHaveLength(open.length);
    }
    await Promise.all(others.map((other) => other.exit()));
    for (const place of places) {
      const folder = openAt(place);
      expect(runFolders(place)).toHaveLength(1);
      expect(folder.remove()).toStrictEqual(REMOVED);
      rmSync(place.root, { recursive: true });
    }
  });
});
