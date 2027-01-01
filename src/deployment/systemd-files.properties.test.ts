// T125, T198 deployment: the invariants of the systemd files (src/deployment/SPEC.md § Invariants), over the eight files
// as they are, over generated paths for the placeholders and over orders of reading. fast-check runs with a fixed seed.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALERT,
  BACKUP,
  BACKUP_TIMER,
  CHECK,
  type FileName,
  FILES,
  fillIn,
  formProblems,
  IMPORT,
  isFinanceUnit,
  parseUnit,
  type Paths,
  placeholdersIn,
  PUSH,
  SERVICES,
  TARGET,
  textOf,
  TIMER,
  wordsOf,
} from "../../tests/helpers/deployment.js";

const SEED = { seed: 125 };

const LETTERS_AND_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789".split(
  "",
);

/** § Placeholders: `/` and then one or more letters, digits, `/`, `.`, `_` or `-`, without `__`. */
const pathArb: fc.Arbitrary<string> = fc
  .string({
    unit: fc.oneof(fc.constantFrom("/", ".", "_", "-"), fc.constantFrom(...LETTERS_AND_DIGITS)),
    minLength: 1,
    maxLength: 60,
  })
  .map((rest) => `/${rest}`)
  .filter((path) => !path.includes("__"));

const pathsArb: fc.Arbitrary<Paths> = fc.record({
  __NODE__: pathArb,
  __REPOSITORY__: pathArb,
  __CONFIG_FILE__: pathArb,
  __SECRETS_DIR__: pathArb,
  __STORE_DIR__: pathArb,
  __BACKUP_DIR__: pathArb,
});

describe("invariant: filling in the placeholders", () => {
  it.each(FILES)("%s: any paths give the same form and names, without a placeholder", (file) => {
    const text = textOf(file);
    const names = (of: string) => parseUnit(of).directives.map((d) => `[${d.section}] ${d.key}`);
    const before = names(text);
    expect(before).not.toEqual([]);
    fc.assert(
      fc.property(pathsArb, (paths) => {
        const filled = fillIn(text, paths);
        expect(formProblems(filled)).toEqual([]);
        expect(names(filled)).toEqual(before);
        expect(placeholdersIn(filled)).toEqual([]);
      }),
      SEED,
    );
  });

  it.each(SERVICES)("%s: any paths give an ExecStart= of three words", (file) => {
    const text = textOf(file);
    fc.assert(
      fc.property(pathsArb, (paths) => {
        const started = parseUnit(fillIn(text, paths)).directives.filter(
          (d) => d.key === "ExecStart",
        );
        expect(started.map((d) => d.value.split(" ").length)).toEqual([3]);
      }),
      SEED,
    );
  });
});

/** Sorts units by their After=: again and again the first one that waits for none of those that are left. */
function sortedByAfter(
  units: readonly string[],
  after: ReadonlyMap<string, readonly string[]>,
): string[] {
  const sorted: string[] = [];
  let left = [...units];
  while (left.length > 0) {
    const next = left.find((unit) => !after.get(unit)?.some((other) => left.includes(other)));
    if (next === undefined) throw new Error(`a circle: ${left.join(", ")}`);
    sorted.push(next);
    left = left.filter((unit) => unit !== next);
  }
  return sorted;
}

describe("invariant: the order of the four services", () => {
  it("is import, push, check, alert command, in whatever order Wants= and the files are read", () => {
    const afterOf = new Map(FILES.map((file) => [file, wordsOf(file, "After")]));
    const wants = wordsOf(TARGET, "Wants");
    fc.assert(
      fc.property(
        fc.shuffledSubarray(wants, { minLength: wants.length }),
        fc.shuffledSubarray([...FILES], { minLength: FILES.length }),
        (wanted, files) => {
          const after = new Map<string, readonly string[]>(
            files.map((file) => [file, afterOf.get(file) ?? []]),
          );
          const read = files.filter((file) => wanted.includes(file));
          expect(sortedByAfter(wanted, after)).toEqual([IMPORT, PUSH, CHECK, ALERT]);
          expect(sortedByAfter(read, after)).toEqual([IMPORT, PUSH, CHECK, ALERT]);
        },
      ),
      SEED,
    );
  });
});

/** The finance units that a start of `from` reaches by Unit= and Wants=, without itself, sorted. */
function reachedFrom(from: FileName): string[] {
  const reached = new Set<FileName>([from]);
  // Walking through a Set also visits what is added on the way.
  for (const file of reached)
    for (const other of [...wordsOf(file, "Unit"), ...wordsOf(file, "Wants")])
      if (isFinanceUnit(other)) reached.add(other);
  reached.delete(from);
  return [...reached].sort();
}

describe("invariant: what a timer reaches by Unit= and Wants=", () => {
  it("finance.timer reaches the import, the push, the check and the alert command, and never the backup", () => {
    expect(reachedFrom(TIMER)).toEqual([ALERT, CHECK, IMPORT, PUSH, TARGET].sort());
  });

  it("finance-backup.timer reaches the backup, and never the import, the push, the check or the alert command", () => {
    expect(reachedFrom(BACKUP_TIMER)).toEqual([BACKUP]);
  });
});
