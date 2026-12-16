// T032 planner-web Startup: withholding tables and rules (src/planner-web/SPEC.md § Startup, Withholding
// rules; criterion W43, example Y9). Facts, tax year and tables are synthetic (income year 2030, table
// "9001": 50 000 a month → 13 000). The example baseline has an income of 5 000 a month with a 30 % card.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type HtmlElement, readableText } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { cells, kr } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addTableCardIncome,
  createScenario,
  getPage,
  installStartupGuards,
  installTables,
  logIn,
  newestLink,
  PIN_NAMES,
  type PinName,
  pinsFor,
  READY,
  type Running,
  setConfig,
  type Setup,
  setUpStartup,
  startReady,
  tablesText,
  useTablesDir,
  writeFacts,
  zipPath,
} from "../../tests/helpers/startup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { flipped, zipOf } from "../../tests/helpers/tables.js";

installStartupGuards();

const notLoaded = (reason: string): string =>
  `finance: warning: withholding tables not loaded (${reason})`;
const notAvailable = (kind: string): string =>
  `finance: warning: withholding rules not available (${kind})`;

/** The page of a new scenario without changes: both sides show the baseline. */
async function showPage(run: Running): Promise<HtmlElement> {
  const visitor = await logIn(newestLink(run));
  return getPage(visitor, await createScenario(visitor, "Unchanged"));
}

/** Gross 5 000, 30 % → 1 500 withheld. */
const PERCENT_CARD = {
  "baseline.incomes.inc-002.gross": kr(500_000),
  "baseline.incomes.inc-002.withholding": kr(150_000),
  "baseline.incomes.inc-002.net": kr(350_000),
};
/** Gross 50 000, table 9001 → 13 000 withheld. */
const TABLE_CARD = {
  "baseline.incomes.inc-003.gross": kr(5_000_000),
  "baseline.incomes.inc-003.withholding": kr(1_300_000),
  "baseline.incomes.inc-003.net": kr(3_700_000),
};

/** The tables are not loaded for this reason, and the start succeeds with one warning before the ready line. */
async function expectNotLoaded(setup: Setup, reason: string): Promise<Running> {
  const run = await startReady(setup);
  expect(run.err).toEqual([notLoaded(reason), READY]);
  return run;
}

describe("W43 without store.tables_dir", () => {
  it("there is no warning, and the percentage-card income is calculated", async () => {
    const run = await startReady(await setUpStartup());
    expect(run.err).toEqual([READY]);
    expect(cells(await showPage(run))).toMatchObject(PERCENT_CARD);
  });

  it("an income with a table card gives the planner error no-tables on the page", async () => {
    const setup = await setUpStartup();
    addTableCardIncome(setup);
    const run = await startReady(setup);
    expect(run.err).toEqual([READY]);
    const page = await showPage(run);
    expect(readableText(page)).toContain("no-tables");
    expect(cells(page)).toEqual({});
  });
});

describe("W43 tables that cannot be loaded", () => {
  it("Y9: an empty tables directory gives the warning (missing), and the stop gives 0", async () => {
    const setup = await setUpStartup();
    useTablesDir(setup);
    writeFacts(setup, pinsFor());
    const run = await expectNotLoaded(setup, "missing");
    expect(cells(await showPage(run))).toMatchObject(PERCENT_CARD);
    expect(await run.stop()).toBe(0);
  });

  it("an empty tables directory: an income with a table card gives no-tables on the page", async () => {
    const setup = await setUpStartup();
    useTablesDir(setup);
    writeFacts(setup, pinsFor());
    addTableCardIncome(setup);
    const page = await showPage(await expectNotLoaded(setup, "missing"));
    expect(readableText(page)).toContain("no-tables");
    expect(cells(page)).toEqual({});
  });

  it("an income year without pinned facts gives the warning (no-pinned-values)", async () => {
    const setup = await setUpStartup();
    useTablesDir(setup);
    const run = await expectNotLoaded(setup, "no-pinned-values");
    expect(cells(await showPage(run))).toMatchObject(PERCENT_CARD);
  });

  it.each(PIN_NAMES)("one missing fact, %s, gives (no-pinned-values)", async (name) => {
    const setup = await setUpStartup();
    installTables(setup);
    writeFacts(
      setup,
      Object.fromEntries(Object.entries(pinsFor()).filter(([other]) => other !== name)),
    );
    await expectNotLoaded(setup, "no-pinned-values");
  });

  it.each(PIN_NAMES)("one unknown fact, %s, gives (no-pinned-values)", async (name) => {
    const setup = await setUpStartup();
    installTables(setup);
    writeFacts(setup, pinsFor(), { unknown: [name] });
    await expectNotLoaded(setup, "no-pinned-values");
  });

  it.each<[PinName, string]>([
    ["zip_bytes", "12.5"],
    ["zip_bytes", "-1"],
    ["zip_bytes", "0x10"],
    ["zip_bytes", "1 000"],
    ["entry_bytes", "about 60"],
    ["entry_bytes", "1e3"],
  ])("a size that is not decimal digits, %s = %s, gives (no-pinned-values)", async (name, text) => {
    const setup = await setUpStartup();
    installTables(setup);
    writeFacts(setup, { ...pinsFor(), [name]: text });
    await expectNotLoaded(setup, "no-pinned-values");
  });

  it("a zip with one changed byte gives store's reason (checksum-mismatch)", async () => {
    const setup = await setUpStartup();
    installTables(setup);
    writeWithMode(zipPath(setup), flipped(zipOf(tablesText()), 40));
    await expectNotLoaded(setup, "checksum-mismatch");
  });

  it("a verified file with a line that is no table line gives the parser's reason (bad-line)", async () => {
    const setup = await setUpStartup();
    installTables(setup, `${tablesText()}not a table line\r\n`);
    await expectNotLoaded(setup, "bad-line");
  });
});

describe("W43 valid synthetic tables", () => {
  it("an income with a table card is calculated, and so is the percentage card, without a warning", async () => {
    const setup = await setUpStartup();
    installTables(setup);
    addTableCardIncome(setup);
    const run = await startReady(setup);
    expect(run.err).toEqual([READY]);
    expect(cells(await showPage(run))).toMatchObject({ ...PERCENT_CARD, ...TABLE_CARD });
  });
});

describe("W43 withholding rules that cannot be built", () => {
  it("an income year without a tax file gives (missing-year), and a gross income gives no-withholding-rules", async () => {
    const setup = await setUpStartup();
    setConfig(setup, "tax", "income_year", 2032);
    const run = await startReady(setup);
    expect(run.err).toEqual([notAvailable("missing-year"), READY]);
    const page = await showPage(run);
    expect(readableText(page)).toContain("no-withholding-rules");
    expect(cells(page)).toEqual({});
    expect(await run.stop()).toBe(0);
  });

  it("with a tables directory too, both warnings are given: first the tables, then the rules", async () => {
    const setup = await setUpStartup();
    installTables(setup); // pinned for 2030 only
    setConfig(setup, "tax", "income_year", 2032);
    const run = await startReady(setup);
    expect(run.err).toEqual([notLoaded("no-pinned-values"), notAvailable("missing-year"), READY]);
  });

  it("an unknown rule fact gives (unknown-value)", async () => {
    const setup = await setUpStartup();
    writeFacts(setup, {}, { plannerFacts: { unknown: ["tax.withholding.rounding"] } });
    const run = await startReady(setup);
    expect(run.err).toEqual([notAvailable("unknown-value"), READY]);
  });
});
