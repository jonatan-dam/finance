// T208 entry file of the tables command: starting it (src/tables-command/SPEC.md § Entry file, steps 1, 3 and 4,
// § Messages; acceptance criteria TE2, TE3, TE4 and the second half of TE11). Each test starts main.ts as a child process
// from a new, unrelated working directory and compares the whole output. The repository's own main.ts always gets the
// recording fetch, which sends nothing (tests/helpers/tables-entry.ts).
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadFacts, pinnedTables } from "../facts/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_UNSAFE,
  copyOnlyMain,
  EACH_UNSAFE,
  type StartOptions,
} from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS } from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tree } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  configure,
  type Edit,
  IN_REPOSITORY,
  NO_ARGUMENTS,
  NO_DIRECTORY,
  NO_FACTS,
  noPins,
  noTables,
  UNEXPECTED,
  withoutTablesDir,
  withTablesDir,
  withYear,
  world,
} from "../../tests/helpers/tables-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  copyTables,
  installTablesEntryCleanup,
  machine,
  MAIN,
  NEEDS_FLAG,
  NETWORK,
  failedWith,
  type Recorded,
  refusedWith,
  runCopy,
  runRecorded,
  UNSET,
  writeFactsIn,
} from "../../tests/helpers/tables-entry.js";

installTablesEntryCleanup();

/** Only this line on stderr, exit code 1, and no address recorded. */
const onlyRefusal = (line: string): Recorded => ({ ...refusedWith(line), addresses: [] });

/**
 * Runs the command with the recording fetch and the income year 2026, whose address the repository's own facts hold, and
 * a tables directory that does not exist. Checks that nothing in the temporary directories of the test has changed.
 */
async function run(
  o: Omit<StartOptions, "env"> & {
    readonly env?: Readonly<Record<string, string>>;
    /** False: FINANCE_CONFIG is not set. */
    readonly config?: boolean;
    readonly edits?: readonly Edit[];
  } = {},
): Promise<Recorded> {
  const { env, config, edits = [], ...start } = o;
  const w = world();
  configure(w, withYear(2026), withTablesDir(join(w.base, "missing")), ...edits);
  const before = tree(w.base);
  const ran = await runRecorded(w, {
    ...start,
    env: { ...(config === false ? {} : { FINANCE_CONFIG: w.configPath }), ...env },
  });
  expect(tree(w.base), "nothing was made or changed").toEqual(before);
  return ran;
}

describe("TE2 started without --disable-sigusr1", { timeout: GENEROUS_MS }, () => {
  const STARTS: readonly {
    readonly how: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly args?: readonly string[];
  }[] = [
    { how: "no flag" },
    { how: "the flag only in NODE_OPTIONS", env: { NODE_OPTIONS: FLAG } },
    { how: "the flag only after the program file", args: [FLAG] },
  ];
  const ONLY_NEEDS_FLAG = onlyRefusal(NEEDS_FLAG);

  for (const { how, env = {}, args = [] } of STARTS) {
    const start = { nodeOptions: [], env, args };

    it(`${how}: gives 1, an empty stdout and on stderr only the line about the flag`, async () => {
      expect(await run(start)).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same with an argument`, async () => {
      expect(await run({ ...start, args: [...args, "2030"] })).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same without FINANCE_CONFIG`, async () => {
      expect(await run({ ...start, config: false })).toEqual(ONLY_NEEDS_FLAG);
    });

    it.each(EACH_UNSAFE)(`${how}: the same with $how`, async ({ env: unsafe }) => {
      expect(await run({ ...start, env: { ...env, ...unsafe } })).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same in a directory that holds no file of the app but main.ts`, async () => {
      expect(await run({ ...start, main: copyOnlyMain(MAIN) })).toEqual(ONLY_NEEDS_FLAG);
    });
  }
});

describe("TE3 started with the flag and with an unsafe environment", {
  timeout: GENEROUS_MS,
}, () => {
  const ONLY_UNSET = onlyRefusal(UNSET);

  it.each(ALL_UNSAFE)(
    "$how: gives 1, an empty stdout and on stderr only the line that names both variables",
    async ({ env }) => {
      expect(await run({ env })).toEqual(ONLY_UNSET);
    },
  );

  describe.each(EACH_UNSAFE)("$how", ({ env }) => {
    it("the same with an argument", async () => {
      expect(await run({ env, args: ["2030"] })).toEqual(ONLY_UNSET);
    });

    it("the same without FINANCE_CONFIG", async () => {
      expect(await run({ env, config: false })).toEqual(ONLY_UNSET);
    });

    it("the same in a directory that holds no file of the app but main.ts", async () => {
      expect(await run({ env, main: copyOnlyMain(MAIN) })).toEqual(ONLY_UNSET);
    });
  });
});

describe("TE4 the repository's own main.ts, started from another working directory", {
  timeout: GENEROUS_MS,
}, () => {
  it("an argument gives 1 with its message, which does not repeat it", async () => {
    expect(await run({ args: ["2030"] })).toEqual(onlyRefusal(NO_ARGUMENTS));
  });

  it("an unset FINANCE_CONFIG gives 1 with its message", async () => {
    expect(await run({ config: false })).toEqual(onlyRefusal("FINANCE_CONFIG is not set"));
  });

  it("a config without store.tables_dir gives 1 with its message", async () => {
    expect(await run({ edits: [withoutTablesDir] })).toEqual(onlyRefusal(NO_DIRECTORY));
  });

  it("a tables directory inside the repository that does not exist gives 1 with its message, and is not made", async () => {
    const inside = repoPath("synthetic-tables-of-a-test");
    expect(existsSync(inside)).toBe(false);
    expect(await run({ edits: [withTablesDir(inside)] })).toEqual(onlyRefusal(IN_REPOSITORY));
    expect(existsSync(inside)).toBe(false);
  });

  it("E19 the year 2100 gives 1 with the id of the first missing fact", async () => {
    expect(await run({ edits: [withYear(2100)] })).toEqual(
      onlyRefusal(noPins("tax.text_tables.2100.url", 2100)),
    );
  });

  it("E20 the year 2026 gives 2, and the one address is that of `pinnedTables` for the repository's own facts", async () => {
    const facts = loadFacts(repoPath("data/facts.json"));
    if (!facts.ok) throw new Error("the repository's own facts cannot be read");
    const pinned = pinnedTables(facts.value, 2026);
    if (!pinned.ok) throw new Error("the repository's own facts have no pinned values for 2026");
    expect(await run()).toEqual({
      ...failedWith(noTables(NETWORK, 2026)),
      addresses: [pinned.value.url],
    });
  });
});

describe("TE4 a copy without `data/facts.json`", { timeout: GENEROUS_MS }, () => {
  it("gives 1 and only `facts: cannot be read`, also when the working directory has a valid one", async () => {
    const { w, server } = await machine();
    const copy = copyTables(w, { facts: false });
    expect(await runCopy(w, copy)).toEqual(refusedWith(NO_FACTS));

    const cwd = tempDir();
    writeFactsIn(cwd, w);
    expect(await runCopy(w, copy, { cwd })).toEqual(refusedWith(NO_FACTS));
    expect(server.connections()).toBe(0);
  });
});

describe("TE11 a file or package that the command needs is missing", {
  timeout: GENEROUS_MS,
}, () => {
  it.each([
    { missing: "the link to the packages", packages: false },
    { missing: "src/store", packages: true },
  ])(
    "without $missing: 1, an empty stdout and only `unexpected error`, with no path",
    async ({ packages }) => {
      const { w, server } = await machine();
      const copy = copyTables(w, { packages });
      if (packages) rmSync(join(copy.root, "src/store"), { recursive: true });
      const before = tree(w.base);
      expect(await runCopy(w, copy)).toEqual(refusedWith(UNEXPECTED));
      expect(server.connections()).toBe(0);
      expect(tree(w.base)).toEqual(before);
    },
  );
});
