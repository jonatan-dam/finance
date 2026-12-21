// T061 push command: the arguments (src/push-command/SPEC.md § Arguments, § Messages; acceptance criterion
// PC2). Every refused case gives 1 with its one message on stderr, nothing on stdout, no createClient call,
// and no marker from the arguments in any line. Arguments come first, so a refusal does not depend on the
// config or the secrets.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  MARK,
  PATH_MESSAGE,
  type Ran,
  runCommand,
  rowsOf,
  setUp,
  USAGE,
} from "../../tests/helpers/push-command.js";

afterEach(removeTempDirs);

/** The command refused with exactly `message`, made no client, and repeated no marker. */
function expectRefused(ran: Ran, message: string): void {
  expect(ran.code).toBe(1);
  expect(ran.err).toEqual([message]);
  expect(ran.out).toEqual([]);
  expect(ran.created).toEqual([]);
  expect(ran.trace).toEqual([]);
  for (const line of [...ran.out, ...ran.err]) expect(line).not.toContain(MARK.arg);
}

const marked = (name: string) => `/tmp/${MARK.arg}/${name}.json`;

describe("PC2 refused arguments give 1 with the usage message", () => {
  const cases: readonly [string, (records: string) => string[]][] = [
    ["no arguments", () => []],
    ["an unknown argument", (r) => ["--records", r, `--${MARK.arg}`]],
    ["an unknown argument alone", () => [MARK.arg]],
    ["--records twice", (r) => ["--records", r, "--records", r]],
    ["--preview twice", (r) => ["--preview", "--records", r, "--preview"]],
    ["--records as the last argument", () => ["--preview", "--records"]],
    ["--records alone", () => ["--records"]],
    ["the form --records=<path>", (r) => [`--records=${r}`]],
    ["the form --records=<path> with a marker", () => [`--records=${marked("r")}`]],
    ["--preview without --records", () => ["--preview"]],
    ["a path without --records", (r) => [r]],
    ["an empty argument", (r) => ["--records", r, ""]],
    ["a short flag", (r) => ["-p", "--records", r]],
  ];
  for (const [what, args] of cases) {
    it(what, async () => {
      const setup = setUp();
      expectRefused(await runCommand(setup, { args: args(setup.recordsPath) }), USAGE);
    });
  }

  it("arguments are checked before the config: no arguments and no environment still give the usage message", async () => {
    const setup = setUp();
    expectRefused(await runCommand(setup, { args: [], env: {} }), USAGE);
  });
});

describe("PC2 a records path that is relative or has a .. segment gives 1 with its message", () => {
  const cases: readonly [string, string][] = [
    ["a relative path", `${MARK.arg}/records.json`],
    ["a path relative to the current directory", `./${MARK.arg}.json`],
    ["a .. segment in the middle", `/tmp/${MARK.arg}/../records.json`],
    ["a .. segment at the end", `/tmp/${MARK.arg}/..`],
    ["an empty path", ""],
  ];
  for (const [what, path] of cases) {
    it(what, async () => {
      const setup = setUp();
      expectRefused(await runCommand(setup, { args: ["--records", path] }), PATH_MESSAGE);
    });
  }

  it("a relative path with --preview before it", async () => {
    const setup = setUp();
    expectRefused(
      await runCommand(setup, { args: ["--preview", "--records", `${MARK.arg}.json`] }),
      PATH_MESSAGE,
    );
  });
});

describe("PC2 accepted arguments", () => {
  it("--preview --records F is accepted and previews: no write, no sync, nothing saved", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { args: ["--preview", "--records", setup.recordsPath] });
    expect(ran.code).toBe(0);
    expect(ran.created).toHaveLength(1);
    expect(ran.trace).toEqual(["open", "accounts", "entries act-001", "entries act-002", "close"]);
    expect(rowsOf(setup)).toEqual([]);
  });

  it("--records F --preview is accepted and previews in the same way", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { args: ["--records", setup.recordsPath, "--preview"] });
    expect(ran.code).toBe(0);
    expect(ran.created).toHaveLength(1);
    expect(ran.trace).toEqual(["open", "accounts", "entries act-001", "entries act-002", "close"]);
    expect(rowsOf(setup)).toEqual([]);
  });

  it("--records F alone is accepted and pushes", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { args: ["--records", setup.recordsPath] });
    expect(ran.code).toBe(0);
    expect(ran.trace).toContain("sync");
  });
});
