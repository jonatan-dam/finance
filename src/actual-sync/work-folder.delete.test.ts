// T052 Work folder: deleting (src/actual-sync/SPEC.md § The client › Work folder, rule 5, "Removing" and
// "Deleting"; acceptance criteria K8, K9, K11 and K12). A directory without write access stands for an item
// that cannot be deleted: nothing in it can be removed.
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A,
  B,
  installCleanup,
  LOCK,
  makePlace,
  NEW_LOCK,
  openAt,
  openElsewhere,
  optionsOf,
  PATIENCE_MS,
  type Place,
  put,
  tree,
  without,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder } from "./index.js";

installCleanup();

const OK = { ok: true, value: null };
const CLEANUP_FAILED = { ok: false, error: "cleanup-failed" };

/** A file and a directory with a file, outside the work directory, for symbolic links to point at. */
function putTargets(place: Place): string {
  const outside = join(place.root, "outside");
  put(outside, { "file.txt": "invented, keep", "dir/file.txt": "invented, keep" });
  return outside;
}

/** Symbolic links in `dir` to the file, the directory and nothing. */
function putLinks(dir: string, outside: string): void {
  mkdirSync(dir, { recursive: true });
  symlinkSync(join(outside, "file.txt"), join(dir, "to-file"));
  symlinkSync(join(outside, "dir"), join(dir, "to-dir"));
  symlinkSync(join(outside, "missing"), join(dir, "to-nothing"));
}

/**
 * Fills `dir` with files and directories on two levels, each with a directory `stuck` without write access
 * that holds a file. The names of the items beside `stuck` sort before and after it.
 */
function putStuck(dir: string): void {
  const beside = { "a.txt": "x", "b/data.txt": "x", "y/data.txt": "x", "z.txt": "x", "c/": "" };
  for (const level of [dir, join(dir, "level")]) {
    put(level, { ...beside, "stuck/data.txt": "invented, stuck" });
    chmodSync(join(level, "stuck"), 0o500);
    chmodSync(level, 0o750);
  }
}

/** What has to be left of `putStuck`, as paths below the work directory: no mode has changed. */
const leftOfStuck = (name: string): Record<string, string> => ({
  [name]: "directory 0750",
  [`${name}/level`]: "directory 0750",
  [`${name}/level/stuck`]: "directory 0500",
  [`${name}/level/stuck/data.txt`]: "file 0600: invented, stuck",
  [`${name}/stuck`]: "directory 0500",
  [`${name}/stuck/data.txt`]: "file 0600: invented, stuck",
});

function restoreAccess(dir: string): void {
  for (const level of [dir, join(dir, "level")]) chmodSync(join(level, "stuck"), 0o700);
}

describe("K8 leftover folders of crashed runs", () => {
  it("several, with nested files and directories, are all deleted", () => {
    const place = makePlace();
    const names = [A, B, `actual-run-${"0123456789abcdef".repeat(2)}`];
    put(join(place.workDir, A), { "data.txt": "x", ".hidden": "x", "b/c/d/data.txt": "x" });
    put(join(place.workDir, B), { "b/c/": "", "b/data.txt": "x" });
    put(join(place.workDir, names[2] ?? ""), {});
    const folder = openAt(place);
    expect(tree(place.workDir)).toEqual({
      ".": "directory 0700",
      [LOCK]: NEW_LOCK,
      [basename(folder.path)]: "directory 0700",
    });
  });

  it("a symbolic link in one, to a file or a directory elsewhere, does not change its target", () => {
    const place = makePlace();
    const outside = putTargets(place);
    putLinks(join(place.workDir, A), outside);
    putLinks(join(place.workDir, A, "deep/er"), outside);
    const before = tree(outside);
    openAt(place);
    expect(existsSync(join(place.workDir, A))).toBe(false);
    expect(tree(outside)).toEqual(before);
  });

  it("directories whose name nearly matches are untouched", () => {
    const place = makePlace();
    const names = [
      `actual-run-${"a".repeat(31)}`,
      `actual-run-${"a".repeat(33)}`,
      `actual-run-${"a".repeat(31)}A`,
      `actual-run-${"a".repeat(31)}g`,
      `actual-runs-${"a".repeat(32)}`,
      `Actual-run-${"a".repeat(32)}`,
      `x${A}`,
      `${A}.old`,
      "a".repeat(32),
    ];
    for (const name of names) put(join(place.workDir, name), { "data.txt": "invented, keep" });
    // A matching name counts only directly in the work directory.
    put(join(place.workDir, "other"), { [`${A}/data.txt`]: "invented, keep" });
    const before = tree(place.workDir);
    const folder = openAt(place);
    expect(without(tree(place.workDir), LOCK, basename(folder.path))).toEqual(before);
  });

  it("a regular file and symbolic links whose names match are untouched, and so are the links' targets", () => {
    const place = makePlace();
    const outside = putTargets(place);
    put(place.workDir, { [A]: "invented, keep" });
    symlinkSync(join(outside, "dir"), join(place.workDir, B));
    symlinkSync(join(outside, "missing"), join(place.workDir, `actual-run-${"c".repeat(32)}`));
    const before = tree(place.root);
    const folder = openAt(place);
    const run = `work/${basename(folder.path)}`;
    expect(without(tree(place.root), `work/${LOCK}`, run)).toEqual(before);
  });
});

describe("K9 a leftover that cannot be deleted", { timeout: PATIENCE_MS }, () => {
  it.each([
    ["first", A, B],
    ["last", B, A],
  ])(
    "when its name sorts %s: cleanup-failed, all that can be deleted is gone, and the lock is free",
    async (_order, stuck, other) => {
      const place = makePlace();
      putStuck(join(place.workDir, stuck));
      put(join(place.workDir, other), { "b/data.txt": "x", "data.txt": "x" });

      expect(openWorkFolder(optionsOf(place))).toStrictEqual(CLEANUP_FAILED);
      const left = { ".": "directory 0700", [LOCK]: NEW_LOCK, ...leftOfStuck(stuck) };
      expect(tree(place.workDir)).toEqual(left);

      // With the lock still held, another process would get busy.
      expect(await openElsewhere(place)).toBe("cleanup-failed");
      expect(tree(place.workDir)).toEqual(left);

      restoreAccess(join(place.workDir, stuck));
      const folder = openAt(place);
      expect(readdirSync(place.workDir).sort()).toEqual([LOCK, basename(folder.path)].sort());
    },
  );

  it("in a directory without write access, the contents of a directory with write access are gone", () => {
    const place = makePlace();
    const stuck = join(place.workDir, A, "stuck");
    put(stuck, { "open/data.txt": "x", "open/b/data.txt": "x" });
    chmodSync(stuck, 0o500);
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(CLEANUP_FAILED);
    expect(without(tree(place.workDir), LOCK)).toEqual({
      ".": "directory 0700",
      [A]: "directory 0700",
      [`${A}/stuck`]: "directory 0500",
      [`${A}/stuck/open`]: "directory 0700",
    });
  });

  it("an empty directory can be deleted whatever its own mode is, so it does not stop the run", () => {
    const place = makePlace();
    for (const [name, mode] of [
      ["read-only", 0o500],
      ["no-access", 0o000],
    ] as const) {
      put(join(place.workDir, A, name), {});
      chmodSync(join(place.workDir, A, name), mode);
    }
    const folder = openAt(place);
    expect(readdirSync(place.workDir).sort()).toEqual([LOCK, basename(folder.path)].sort());
  });
});

describe("K11 remove", { timeout: PATIENCE_MS }, () => {
  it("deletes the folder with nested content, and only the lock file is left", () => {
    const place = makePlace();
    const folder = openAt(place);
    put(folder.path, { "data.txt": "x", ".hidden": "x", "b/c/d/data.txt": "x", "b/empty/": "" });
    expect(folder.remove()).toStrictEqual(OK);
    expect(tree(place.workDir)).toEqual({ ".": "directory 0700", [LOCK]: NEW_LOCK });
  });

  it("gives ok when the folder was already gone, and frees the lock", async () => {
    const place = makePlace();
    const folder = openAt(place);
    rmSync(folder.path, { recursive: true });
    expect(folder.remove()).toStrictEqual(OK);
    expect(tree(place.workDir)).toEqual({ ".": "directory 0700", [LOCK]: NEW_LOCK });
    expect(await openElsewhere(place)).toBe("ok");
  });

  it("deletes symbolic links in the folder, and their targets are unchanged", () => {
    const place = makePlace();
    const outside = putTargets(place);
    const folder = openAt(place);
    putLinks(folder.path, outside);
    putLinks(join(folder.path, "deep/er"), outside);
    const before = tree(outside);
    expect(folder.remove()).toStrictEqual(OK);
    expect(readdirSync(place.workDir)).toEqual([LOCK]);
    expect(tree(outside)).toEqual(before);
  });

  it.each(["dir", "missing"])(
    "when the folder was replaced by a symbolic link (to: %s), deletes the link only",
    (target) => {
      const place = makePlace();
      const outside = putTargets(place);
      const folder = openAt(place);
      rmSync(folder.path, { recursive: true });
      symlinkSync(join(outside, target), folder.path);
      const before = tree(outside);
      expect(folder.remove()).toStrictEqual(OK);
      expect(readdirSync(place.workDir)).toEqual([LOCK]);
      expect(tree(outside)).toEqual(before);
    },
  );

  it("a second call gives ok and changes nothing, also when there is a new directory at the old path", () => {
    const place = makePlace();
    const folder = openAt(place);
    expect(folder.remove()).toStrictEqual(OK);
    expect(folder.remove()).toStrictEqual(OK);
    put(folder.path, { "data.txt": "invented, keep" });
    const before = tree(place.workDir);
    expect(folder.remove()).toStrictEqual(OK);
    expect(tree(place.workDir)).toEqual(before);
  });

  it("a second call changes nothing for a folder opened since: its files stay and it keeps the lock", async () => {
    const place = makePlace();
    const old = openAt(place);
    expect(old.remove()).toStrictEqual(OK);
    const folder = openAt(place);
    put(folder.path, { "data.txt": "invented, keep" });
    const before = tree(place.workDir);
    expect(old.remove()).toStrictEqual(OK);
    expect(tree(place.workDir)).toEqual(before);
    expect(openWorkFolder(optionsOf(place))).toStrictEqual({ ok: false, error: "busy" });
    expect(await openElsewhere(place)).toBe("busy");
    expect(folder.remove()).toStrictEqual(OK);
  });
});

describe("K12 remove when an item cannot be deleted", { timeout: PATIENCE_MS }, () => {
  it("gives cleanup-failed every time, leaves only what is stuck, and frees the lock for a run that can clean up", async () => {
    const place = makePlace();
    const folder = openAt(place);
    const name = basename(folder.path);
    putStuck(folder.path);
    const left = { ".": "directory 0700", [LOCK]: NEW_LOCK, ...leftOfStuck(name) };

    expect(folder.remove()).toStrictEqual(CLEANUP_FAILED);
    expect(tree(place.workDir)).toEqual(left);
    expect(folder.remove()).toStrictEqual(CLEANUP_FAILED);

    // Not busy: the lock is free, in this process and for others.
    expect(openWorkFolder(optionsOf(place))).toStrictEqual(CLEANUP_FAILED);
    expect(await openElsewhere(place)).toBe("cleanup-failed");
    expect(tree(place.workDir)).toEqual(left);

    restoreAccess(folder.path);
    const restored = tree(place.workDir);
    expect(folder.remove()).toStrictEqual(CLEANUP_FAILED);
    expect(tree(place.workDir), "a later call does not touch the disk").toEqual(restored);

    const next = openAt(place);
    expect(readdirSync(place.workDir).sort()).toEqual([LOCK, basename(next.path)].sort());
    expect(next.remove()).toStrictEqual(OK);
  });

  it("when only the folder itself cannot be deleted, its contents are gone and the lock is free", () => {
    const place = makePlace();
    const folder = openAt(place);
    put(folder.path, { "data.txt": "x", "b/data.txt": "x" });
    chmodSync(place.workDir, 0o500);
    expect(folder.remove()).toStrictEqual(CLEANUP_FAILED);
    expect(tree(place.workDir)).toEqual({
      ".": "directory 0500",
      [LOCK]: NEW_LOCK,
      [basename(folder.path)]: "directory 0700",
    });
    chmodSync(place.workDir, 0o700);
    expect(openAt(place).remove()).toStrictEqual(OK);
  });
});
