// T052 Work folder: opening (src/actual-sync/SPEC.md § The client › Work folder, rules 1 to 3, 5 and 6;
// acceptance criteria K2, K3, K4 and K5). Real temporary directories with invented files.
import { chmodSync, lstatSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installCleanup,
  LOCK,
  makePlace,
  NEW_LOCK,
  openAt,
  opened,
  openElsewhere,
  optionsOf,
  PATIENCE_MS,
  type Place,
  RUN_NAME,
  tree,
} from "../../tests/helpers/work-folder.js";
import { openWorkFolder, type WorkFolderOptions } from "./index.js";

installCleanup();

const REFUSED = { ok: false, error: "work-folder" };

/** Expects `work-folder`, with nothing created or changed anywhere in the test's directory. */
function expectRefused(place: Place, options: Partial<WorkFolderOptions>): void {
  const before = tree(place.root);
  expect(openWorkFolder({ ...optionsOf(place), ...options })).toStrictEqual(REFUSED);
  expect(tree(place.root)).toEqual(before);
}

/** Expects success, with the new folder directly in `resolved`. */
function expectAccepted(options: WorkFolderOptions, resolved: string): void {
  const folder = opened(openWorkFolder(options));
  expect(dirname(folder.path)).toBe(resolved);
  expect(lstatSync(folder.path).isDirectory()).toBe(true);
  expect(folder.remove()).toStrictEqual({ ok: true, value: null });
}

describe("K2 opening in an empty work directory", () => {
  it("gives a new, empty directory with mode 0700 directly in it, and an empty lock file with mode 0600", () => {
    const place = makePlace();
    const folder = openAt(place);
    const name = basename(folder.path);
    expect(name).toMatch(RUN_NAME);
    expect(folder.path).toBe(join(place.workDir, name));
    expect(tree(place.workDir)).toEqual({
      ".": "directory 0700",
      [LOCK]: NEW_LOCK,
      [name]: "directory 0700",
    });
  });

  it("a run after remove gets another name, and the same lock file is used again", () => {
    const place = makePlace();
    const names = new Set<string>();
    const lockFiles = new Set<number>();
    for (let run = 0; run < 5; run += 1) {
      const folder = openAt(place);
      names.add(folder.path);
      lockFiles.add(lstatSync(join(place.workDir, LOCK)).ino);
      expect(folder.remove()).toStrictEqual({ ok: true, value: null });
    }
    expect(names.size).toBe(5);
    expect(lockFiles.size).toBe(1);
  });
});

describe("K3 paths that cannot be used give work-folder, and nothing is created or changed", () => {
  it("workDir is the empty string", () => {
    expectRefused(makePlace(), { workDir: "" });
  });

  it("workDir is relative, also when it leads to a valid directory", () => {
    const place = makePlace();
    expectRefused(place, { workDir: relative(process.cwd(), place.workDir) });
  });

  it.each([
    ["in the middle", (p: Place) => `${p.root}/repo/../work`],
    ["at the end", (p: Place) => `${p.workDir}/sub/..`],
  ])("workDir has a `..` segment %s, also when it leads to a valid directory", (_where, path) => {
    const place = makePlace();
    mkdirSync(join(place.workDir, "sub"));
    expectRefused(place, { workDir: path(place) });
  });

  it("workDir has a NUL character", () => {
    const place = makePlace();
    expectRefused(place, { workDir: `${place.workDir}\0` });
    expectRefused(place, { workDir: `${place.root}/\0/work` });
  });

  it("workDir is missing", () => {
    const place = makePlace();
    expectRefused(place, { workDir: join(place.root, "missing") });
    expectRefused(place, { workDir: join(place.root, "missing", "work") });
  });

  it("workDir is a regular file, or a symbolic link to one", () => {
    const place = makePlace();
    const file = join(place.root, "file");
    writeFileSync(file, "invented", { mode: 0o600 });
    symlinkSync(file, join(place.root, "link"));
    expectRefused(place, { workDir: file });
    expectRefused(place, { workDir: join(place.root, "link") });
  });

  it("workDir is a symbolic link to nothing", () => {
    const place = makePlace();
    const link = join(place.root, "link");
    symlinkSync(join(place.root, "missing"), link);
    expectRefused(place, { workDir: link });
  });

  it("repoDir is relative, also when it leads to a directory, or empty", () => {
    const place = makePlace();
    expectRefused(place, { repoDir: relative(process.cwd(), place.repoDir) });
    expectRefused(place, { repoDir: "" });
  });

  it("repoDir is missing", () => {
    const place = makePlace();
    expectRefused(place, { repoDir: join(place.root, "missing") });
  });

  it("a name that only contains two dots is no `..` segment and is accepted", () => {
    const place = makePlace();
    const workDir = join(place.root, "work..dir");
    mkdirSync(workDir, { mode: 0o700 });
    expectAccepted({ ...optionsOf(place), workDir }, workDir);
  });
});

describe("K4 the work directory and the repository", () => {
  /** A directory with mode 0700 in the repository, so that only its place is wrong. */
  function inRepository(place: Place, ...names: string[]): string {
    const dir = join(place.repoDir, ...names);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  it("the repository's directory itself is refused", () => {
    const place = makePlace();
    expectRefused(place, { workDir: place.repoDir });
    expectRefused(place, { workDir: `${place.repoDir}/` });
  });

  it.each([[["work"]], [["deep", "er", "work"]], [["..work"]]])(
    "a directory below it is refused: %j",
    (names) => {
      const place = makePlace();
      expectRefused(place, { workDir: inRepository(place, ...names) });
    },
  );

  it("every directory is below the root directory, so with that as the repository all are refused", () => {
    expectRefused(makePlace(), { repoDir: "/" });
  });

  it("both are refused when they are reached through a symbolic link", () => {
    const place = makePlace();
    const below = inRepository(place, "work");
    symlinkSync(place.repoDir, join(place.root, "to-repo"));
    symlinkSync(below, join(place.root, "to-below"));
    expectRefused(place, { workDir: join(place.root, "to-repo") });
    expectRefused(place, { workDir: join(place.root, "to-repo", "work") });
    expectRefused(place, { workDir: join(place.root, "to-below") });
  });

  it("both are refused when the repository is given through a symbolic link", () => {
    const place = makePlace();
    const below = inRepository(place, "work");
    const repoDir = join(place.root, "to-repo");
    symlinkSync(place.repoDir, repoDir);
    expectRefused(place, { repoDir, workDir: place.repoDir });
    expectRefused(place, { repoDir, workDir: below });
  });

  it("a directory next to it, whose name only starts with the repository's name, is accepted", () => {
    const place = makePlace();
    const workDir = `${place.repoDir}-work`;
    mkdirSync(workDir, { mode: 0o700 });
    expectAccepted({ ...optionsOf(place), workDir }, workDir);
  });

  it("a symbolic link to a valid directory is accepted, and path is below the resolved directory", () => {
    const place = makePlace();
    const link = join(place.root, "link");
    symlinkSync(place.workDir, link);
    expectAccepted({ ...optionsOf(place), workDir: link }, place.workDir);
    expectAccepted({ ...optionsOf(place), workDir: `${link}/` }, place.workDir);
    expect(readdirSync(place.workDir)).toEqual([LOCK]);
  });
});

describe("K5 a work directory that the group or others can use gives work-folder, and keeps its mode", () => {
  it.each([0o701, 0o704, 0o710, 0o740, 0o750, 0o755, 0o770, 0o777])("mode %o", (mode) => {
    const place = makePlace();
    chmodSync(place.workDir, mode);
    expectRefused(place, {});
  });

  it("also through a symbolic link", () => {
    const place = makePlace();
    const link = join(place.root, "link");
    symlinkSync(place.workDir, link);
    chmodSync(place.workDir, 0o750);
    expectRefused(place, { workDir: link });
  });
});

describe("rules 4 to 6: a work directory that the user of the app can only partly use", () => {
  it("rule 4: when the lock file cannot be created, the result is work-folder and nothing has changed", () => {
    const place = makePlace();
    chmodSync(place.workDir, 0o500);
    expectRefused(place, {});
  });

  it(
    "rule 5: when the directory cannot be listed, the result is work-folder and the lock is free",
    async () => {
      const place = makePlace();
      chmodSync(place.workDir, 0o300);
      expect(openWorkFolder(optionsOf(place))).toStrictEqual(REFUSED);
      chmodSync(place.workDir, 0o700);
      expect(tree(place.workDir)).toEqual({ ".": "directory 0700", [LOCK]: NEW_LOCK });
      expect(await openElsewhere(place)).toBe("ok");
    },
    PATIENCE_MS,
  );

  it(
    "rule 6: when the new folder cannot be created, the result is work-folder and the lock is free",
    async () => {
      const place = makePlace();
      openAt(place).remove();
      chmodSync(place.workDir, 0o500);
      expectRefused(place, {});
      chmodSync(place.workDir, 0o700);
      expect(await openElsewhere(place)).toBe("ok");
    },
    PATIENCE_MS,
  );
});
