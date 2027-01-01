// T159 tables command: the refusals in the order of src/tables-command/SPEC.md § Order of a command (steps 1 to 6;
// criteria WT3 to WT6). `expectRefused` checks the code 1, the exact lines, that nothing was requested, that the disk is
// unchanged, and that no line holds a marker or a path.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { PIN_NAMES, pinId, SIZE_NAMES, withoutPin } from "../../tests/helpers/pinned-tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configLines,
  configure,
  type Edit,
  expectRefused,
  IN_REPOSITORY,
  installCommandGuards,
  invalidConfig,
  NO_ARGUMENTS,
  NO_DIRECTORY,
  NO_FACTS,
  noPins,
  type Over,
  TEXT_MARKER,
  withoutTablesDir,
  withPercentCard,
  withTablesDir,
  withYear,
  world,
  type World,
  writePins,
} from "../../tests/helpers/tables-command.js";

installCommandGuards();

const noFacts = (w: World): string => join(w.base, "no-facts.json");

describe("WT3 arguments", () => {
  const ARGS = [[""], ["--help"], ["--"], ["x", "y"], [TEXT_MARKER]];

  it.each(ARGS.map((args) => [args]))("%j is refused and not repeated", async (args) => {
    await expectRefused(world(), [NO_ARGUMENTS], { args });
  });

  it.each(ARGS.map((args) => [args]))(
    "%j gives the same with FINANCE_CONFIG unset",
    async (args) => {
      await expectRefused(world(), [NO_ARGUMENTS], { args, env: {} });
    },
  );
});

describe("WT4 the config", () => {
  it("FINANCE_CONFIG is unset", async () => {
    await expectRefused(world(), configLines({}), { env: {} });
  });

  it("the config is not valid: one line for each problem", async () => {
    const w = world();
    configure(w, invalidConfig);
    const lines = configLines({ FINANCE_CONFIG: w.configPath });
    expect(lines.length).toBeGreaterThan(1);
    await expectRefused(w, lines);
  });

  it("the config file does not exist", async () => {
    const w = world();
    const env = { FINANCE_CONFIG: join(w.configPath, "..", "none.json") };
    await expectRefused(w, configLines(env), { env });
  });

  const CARDS: readonly (readonly [string, readonly Edit[]])[] = [
    ["a table card", []],
    ["a percentage card", [withPercentCard]],
  ];
  it.each(CARDS)("no store.tables_dir, with %s, also without a facts file", async (_, card) => {
    const w = world();
    configure(w, withoutTablesDir, ...card);
    await expectRefused(w, [NO_DIRECTORY]);
    await expectRefused(w, [NO_DIRECTORY], { factsPath: noFacts(w) });
  });
});

describe("WT5 a directory in the repository", () => {
  const REPO = "/srv/example-app/repo";
  const INSIDE = [
    REPO,
    `${REPO}/`,
    `${REPO}/tables`,
    `${REPO}/a/b`,
    "/srv//example-app/./repo/tables",
  ];
  const OUTSIDE = [
    "/srv/example-app/repo-tables",
    "/srv/example-app/repo\\tables",
    "/srv/example-app/Repo/tables",
    "/srv/example-app",
    "/",
  ];
  const both = (dirs: readonly string[]) =>
    [REPO, `${REPO}/`].flatMap((repoDir) => dirs.map((dir) => [dir, repoDir] as const));

  it.each(both(INSIDE))(
    "%s is refused with the repository %s, also without a facts file",
    async (dir, repoDir) => {
      const w = world();
      configure(w, withTablesDir(dir));
      await expectRefused(w, [IN_REPOSITORY], { repoDir });
      await expectRefused(w, [IN_REPOSITORY], { repoDir, factsPath: noFacts(w) });
    },
  );

  it.each(both(OUTSIDE))("%s passes this step with the repository %s", async (dir, repoDir) => {
    const w = world();
    configure(w, withTablesDir(dir));
    await expectRefused(w, [NO_FACTS], { repoDir, factsPath: noFacts(w) });
  });
});

describe("WT6 the facts file", () => {
  it("does not exist", async () => {
    const w = world();
    await expectRefused(w, [NO_FACTS], { factsPath: noFacts(w) });
  });

  it.each([
    ["is no JSON", "{"],
    ["has no facts", '{"_synthetic":true}'],
    ["has a fact without fields", '{"_synthetic":true,"facts":[{"id":"example.fact"}]}'],
  ])("%s", async (_, text) => {
    const w = world();
    writeWithMode(w.factsPath, text);
    await expectRefused(w, [NO_FACTS]);
  });
});

describe("WT6 the pinned values", () => {
  it("a year without any of the six facts names the url fact of that year", async () => {
    const w = world();
    configure(w, withYear(2031));
    await expectRefused(w, [noPins("tax.text_tables.2031.url", 2031)]);
  });

  it.each(PIN_NAMES)("only %s is left out", async (name) => {
    const w = world();
    writePins(w, withoutPin(w.pins, name));
    await expectRefused(w, [noPins(pinId(2030, name))]);
  });

  it.each(PIN_NAMES)("only %s is unknown", async (name) => {
    const w = world();
    writePins(w, { ...w.pins, [name]: null });
    await expectRefused(w, [noPins(pinId(2030, name))]);
  });

  it.each(SIZE_NAMES)("only %s is malformed: 1 000", async (name) => {
    const w = world();
    writePins(w, { ...w.pins, [name]: "1 000" });
    await expectRefused(w, [noPins(pinId(2030, name))]);
  });
});

describe("WT6 with two causes the first one in the order of the SPEC is reported", () => {
  type Cause = {
    readonly name: string;
    readonly edits?: (w: World) => readonly Edit[];
    readonly over?: (w: World) => Over;
    readonly prepare?: (w: World) => void;
    readonly lines: (over: Over, w: World) => readonly string[];
  };
  const envOf = (over: Over, w: World) => over.env ?? { FINANCE_CONFIG: w.configPath };
  /** One list for each step; two causes of one step cannot be told apart. */
  const STEPS: readonly (readonly Cause[])[] = [
    [{ name: "an argument", over: () => ({ args: [TEXT_MARKER] }), lines: () => [NO_ARGUMENTS] }],
    [
      {
        name: "no FINANCE_CONFIG",
        over: () => ({ env: {} }),
        lines: (over, w) => configLines(envOf(over, w)),
      },
      {
        name: "a config that is not valid",
        edits: () => [invalidConfig],
        lines: (over, w) => configLines(envOf(over, w)),
      },
    ],
    [{ name: "no directory", edits: () => [withoutTablesDir], lines: () => [NO_DIRECTORY] }],
    [
      {
        name: "a directory in the repository",
        edits: (w) => [withTablesDir(join(w.repoDir, "tables"))],
        lines: () => [IN_REPOSITORY],
      },
    ],
    [
      {
        name: "no facts file",
        over: (w) => ({ factsPath: noFacts(w) }),
        lines: () => [NO_FACTS],
      },
      {
        name: "a facts file that is not valid",
        prepare: (w) => writeWithMode(w.factsPath, "{"),
        lines: () => [NO_FACTS],
      },
    ],
    [
      {
        name: "no pinned values",
        prepare: (w) => {
          writePins(w, {});
        },
        lines: () => [noPins("tax.text_tables.2030.url")],
      },
    ],
  ];
  /** A config cannot lack the directory and have it in the repository; facts without pins are not missing or invalid. */
  const EXCLUDED = new Set(["2,3", "4,5"]);
  const PAIRS = STEPS.flatMap((firsts, i) =>
    STEPS.flatMap((seconds, j) =>
      j > i && !EXCLUDED.has(`${String(i)},${String(j)}`)
        ? firsts.flatMap((a) => seconds.map((b) => [a.name, b.name, a, b] as const))
        : [],
    ),
  );

  it.each(PAIRS)("%s, before %s", async (_, __, first, second) => {
    const w = world();
    configure(w, ...[first, second].flatMap(({ edits }) => edits?.(w) ?? []));
    for (const { prepare } of [first, second]) prepare?.(w);
    const over: Over = { ...first.over?.(w), ...second.over?.(w) };
    await expectRefused(w, first.lines(over, w), over);
  });

  it("without a cause the same world gives 0", async () => {
    expect((await command(world())).code).toBe(0);
  });
});
