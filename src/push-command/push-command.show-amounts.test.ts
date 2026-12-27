// T114 push command: the argument --show-amounts (src/push-command/SPEC.md § Arguments, § Balance in Actual, "Lines";
// acceptance criterion BA10). It is accepted once, in any place, and only with a terminal; it adds the day and the
// difference to the lines of a comparison and changes nothing else. main.ts is tested in push-command.entry-terminal.test.ts.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  balanceLines,
  fakeWith,
  first,
  FORM_CASES,
  linesOf,
  otherLines,
  prepareCase,
  second,
  setUpBalances,
  storedWith,
  TERMINAL_MESSAGE,
  typed,
} from "../../tests/helpers/push-balance.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  PATH_MESSAGE,
  type Ran,
  runCommand,
  type Setup,
  USAGE,
} from "../../tests/helpers/push-command.js";

afterEach(removeTempDirs);

const SHOW = "--show-amounts";

/** Stored balances and an entry in Actual that give a `mismatch`. */
const prepare = (): Promise<Setup> => setUpBalances({ "acc-001": storedWith([first(), second()]) });
const run = (
  setup: Setup,
  args: readonly string[],
  stdoutIsTerminal: boolean,
  env: Setup["env"] = setup.env,
): Promise<Ran> =>
  runCommand(setup, { args, stdoutIsTerminal, env, fake: fakeWith(setup, [typed(-5_000)]) });

function expectRefused(ran: Ran, message: string): void {
  expect(ran.err).toEqual([message]);
  expect(ran.code).toBe(1);
  expect(ran.out).toEqual([]);
  expect(ran.created).toEqual([]);
}

describe("BA10 accepted once, in any place", () => {
  const PLACES: readonly (readonly [string, (records: string) => string[]])[] = [
    ["alone", () => [SHOW]],
    ["before --preview", () => [SHOW, "--preview"]],
    ["after --preview", () => ["--preview", SHOW]],
    ["before --records F", (f) => [SHOW, "--records", f]],
    ["after --records F", (f) => ["--records", f, SHOW]],
    ["between --preview and --records F", (f) => ["--preview", SHOW, "--records", f]],
  ];
  for (const [place, args] of PLACES)
    it(`${place}: the other lines, the calls and the exit code are those without it`, async () => {
      const setup = await prepare();
      const ran = await run(setup, args(setup.recordsPath), true);
      const plain = await prepare();
      const without = await run(
        plain,
        args(plain.recordsPath).filter((arg) => arg !== SHOW),
        true,
      );
      expect(ran.created).toHaveLength(1);
      expect(ran.code).toBe(without.code);
      expect(otherLines(ran)).toEqual(otherLines(without));
      expect(ran.err).toEqual(without.err);
      expect(ran.fake.calls).toEqual(without.fake.calls);
      // With --preview or --records it changes nothing: there is no line about a balance.
      expect(balanceLines(ran)).toHaveLength(place === "alone" ? 2 : 0);
    });

  for (const [what, args] of [
    ["twice", [SHOW, SHOW]],
    ["twice, with --preview in between", [SHOW, "--preview", SHOW]],
  ] as const)
    for (const terminal of [true, false])
      it(`${what}, ${terminal ? "with" : "without"} a terminal: 1 and the usage message`, async () => {
        const setup = await prepare();
        expectRefused(await run(setup, args, terminal), USAGE);
      });
});

describe("BA10 without a terminal it is refused with 1 and only the terminal message", () => {
  const CASES: readonly (readonly [string, (setup: Setup) => string[], boolean])[] = [
    ["alone", () => [SHOW], true],
    ["with --preview", () => [SHOW, "--preview"], true],
    ["with --records F", (setup) => ["--records", setup.recordsPath, SHOW], true],
    ["with FINANCE_CONFIG unset", () => [SHOW], false],
  ];
  for (const [what, args, configured] of CASES)
    it(what, async () => {
      const setup = await prepare();
      const env = configured ? setup.env : { FINANCE_SECRETS_DIR: setup.secretsDir };
      expectRefused(await run(setup, args(setup), false, env), TERMINAL_MESSAGE);
    });

  it("the other rules for arguments come first: an unknown argument gives the usage message", async () => {
    const setup = await prepare();
    expectRefused(await run(setup, [SHOW, "--unknown"], false), USAGE);
  });

  it("the other rules for arguments come first: a relative records path gives its own message", async () => {
    const setup = await prepare();
    expectRefused(await run(setup, [SHOW, "--records", "records.json"], false), PATH_MESSAGE);
  });
});

describe("BA10 what it adds to the lines", () => {
  for (const c of FORM_CASES)
    it(`${c.what}: ${c.adds === undefined ? "nothing" : "the day and the difference"}; every other line and the exit code are the same`, async () => {
      const shown = await prepareCase(c);
      const ran = await runCommand(shown.setup, {
        ...shown.options,
        args: [SHOW],
        stdoutIsTerminal: true,
      });
      expect(balanceLines(ran)).toEqual(linesOf(c, true));

      const hidden = await prepareCase(c);
      const without = await runCommand(hidden.setup, { ...hidden.options, stdoutIsTerminal: true });
      expect(balanceLines(without)).toEqual(linesOf(c));
      expect(otherLines(ran)).toEqual(otherLines(without));
      expect(ran.err).toEqual(without.err);
      expect([ran.code, without.code]).toEqual([c.code, c.code]);
    });

  it("without the argument a terminal makes no difference", async () => {
    const [one, two] = [await prepare(), await prepare()];
    const [terminal, none] = [await run(one, [], true), await run(two, [], false)];
    expect(balanceLines(terminal)).toHaveLength(2);
    expect(terminal.out).toEqual(none.out);
    expect(terminal.err).toEqual(none.err);
    expect(terminal.code).toBe(none.code);
  });
});
