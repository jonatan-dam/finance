// Helpers for the tests of the tax card in the check command (T102; src/check-command/SPEC.md § Output, Tax card). Test
// code only; nothing here is the implementation. The directory `data` of a setup with synthetic facts and tax files,
// every way in which it cannot be loaded, the settings of the tax card in the config, and the setup of the examples K26
// to K35. The rates are the invented ones of src/tax/SPEC.md § Synthetic examples, Tax-card gap.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Edit } from "./check-command.js";
import type { Setup } from "./consent-give.js";
import { docOf, fact, factsDoc, taxDoc, unknownFact } from "./facts.js";
import { type Json, type JsonObject, readJson, setAt } from "./json.js";
import { type DataChange, SCOPE, UNKNOWN, YEAR } from "./tax-card-gap.js";

export type { DataChange } from "./tax-card-gap.js";

// ---- The directory `data` ----

const RATES = readJson("fixtures/tax/tax-card-gap-examples.json") as unknown as {
  readonly rate: string;
  readonly zone_rate: string;
};

const percent = (value: string): Json => ({
  value,
  unit: "percent",
  label: value === UNKNOWN ? "?" : "V",
});

/** The synthetic tax file of `year`: adopted and with the rates of the examples, unless `change` says otherwise. */
function taxDocument(year: number, change: DataChange = {}): JsonObject {
  const doc = taxDoc(2030);
  setAt(doc, "year", year);
  setAt(doc, "status", change.status ?? "adopted");
  setAt(doc, "next_check", "2030-02-01"); // a proposal needs one
  setAt(doc, "ordinary_income.rate", percent(change.rate ?? RATES.rate));
  const zoneRate = percent(change.zone_rate ?? RATES.zone_rate);
  setAt(doc, "ordinary_income.rate_finnmark_nord_troms", zoneRate);
  return doc;
}

function factsDocument(scope: NonNullable<DataChange["scope"]>): JsonObject {
  const facts = factsDoc().facts as Json[];
  if (scope === "?") facts.push(unknownFact(SCOPE));
  else if (scope !== "absent")
    facts.push(fact(SCOPE, { value: "A synthetic rule", unit: "text", label: scope }));
  return docOf(facts);
}

const taxFile = (dir: string, year: number): string => join(dir, "tax", `${String(year)}.json`);

/** Makes the directory `dir` with facts.json and tax/<year>.json, in place of what is there. */
export function writeData(dir: string, change: DataChange = {}): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "tax"), { recursive: true });
  writeFileSync(join(dir, "facts.json"), JSON.stringify(factsDocument(change.scope ?? "V")));
  for (const year of change.years ?? [YEAR])
    writeFileSync(taxFile(dir, year), JSON.stringify(taxDocument(year, change)));
}

/** Where this setup has its directory `data`. `Setup.dataDir` is another one: that of the store. */
const placeOf = (setup: Setup): string => join(dirname(setup.dataDir), "public-data");

/** The directory `data` of this setup. When `putData` has not made it, it is made here, with the data of the examples. */
export function dataDirOf(setup: Setup): string {
  const dir = placeOf(setup);
  if (!existsSync(dir)) writeData(dir);
  return dir;
}

/** Gives the setup a directory `data` that differs in `change` from the data of the examples. */
export function putData(setup: Setup, change: DataChange): void {
  writeData(placeOf(setup), change);
}

/** A path in the setup at which there is nothing. */
export const missingDataDir = (setup: Setup): string => join(dirname(setup.dataDir), "no-data");

/** Every entry below `dir` with its content and the time of its last change; nothing when there is no `dir`. */
export function filesIn(dir: string): readonly string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .sort()
    .map((name) => {
      const stat = statSync(join(dir, name));
      const content = stat.isDirectory() ? "a directory" : readFileSync(join(dir, name), "utf8");
      return `${name}, changed at ${String(stat.mtimeMs)}: ${content}`;
    });
}

/** In every file that `BROKEN_DATA` makes wrong; no line may hold it. */
export const DATA_MARK = "datamark-cg6x";

/** Every way in which `data` cannot be loaded (CG6). `apply` changes a directory that can be loaded. */
export const BROKEN_DATA: readonly {
  readonly name: string;
  readonly apply: (dir: string) => void;
}[] = [
  {
    name: "there is no such directory",
    apply: (dir) => {
      rmSync(dir, { recursive: true });
    },
  },
  {
    name: "there is no facts.json",
    apply: (dir) => {
      rmSync(join(dir, "facts.json"));
    },
  },
  {
    name: "there is no directory tax",
    apply: (dir) => {
      rmSync(join(dir, "tax"), { recursive: true });
    },
  },
  {
    name: "the tax file of the income year is not JSON",
    apply: (dir) => {
      writeFileSync(taxFile(dir, YEAR), `{ "${DATA_MARK}": `);
    },
  },
  {
    name: "the tax file of the income year is not valid",
    apply: (dir) => {
      const doc = { ...taxDocument(YEAR), [DATA_MARK]: DATA_MARK };
      writeFileSync(taxFile(dir, YEAR), JSON.stringify(doc));
    },
  },
  {
    name: "the tax file of another year is not valid",
    apply: (dir) => {
      const doc = { ...taxDocument(YEAR + 1), status: DATA_MARK };
      writeFileSync(taxFile(dir, YEAR + 1), JSON.stringify(doc));
    },
  },
];

// ---- The config ----

const taxSettings =
  (over: JsonObject): Edit =>
  (doc) => {
    Object.assign(doc.tax as JsonObject, over);
  };
/** The interest that the tax card counts on and the expected interest, in øre; null when not known. */
export const interestOf = (card: number | null, expected: number | null): Edit =>
  taxSettings({ card_interest_ore: card, expected_interest_ore: expected });
export const zoneOf = (finnmark_zone: boolean): Edit => taxSettings({ finnmark_zone });
export const incomeYearOf = (income_year: number): Edit => taxSettings({ income_year });

// ---- Results of a command (CG4, CG5 and CG7) ----

export type TaxCardCase = {
  readonly name: string;
  readonly edits: readonly Edit[];
  /** What differs from the data of the examples, whose rates are 20 % and 15 % in the zone. */
  readonly change?: DataChange;
  /** The line of the tax card, without and with `--show-amounts`. */
  readonly plain: string;
  readonly shown: string;
};
const COMPUTED = "tax card: gap computed";
const gapCase = (
  name: string,
  edits: readonly Edit[],
  amounts: string,
  change: DataChange = {},
): TaxCardCase => ({
  name,
  edits,
  change,
  plain: COMPUTED,
  shown: `${COMPUTED}, income year 2030, ${amounts}`,
});
const unknownCase = (
  name: string,
  reason: string,
  edits: readonly Edit[],
  change: DataChange = {},
  source = "",
): TaxCardCase => {
  const plain = `tax card: unknown, ${reason}`;
  return { name, edits, change, plain, shown: `${plain}${source}` };
};
const HIGHER = interestOf(10_000_000, 15_000_000);
const LOWER = interestOf(15_000_000, 10_000_000);
const HIGHER_TEXT = "interest on the card 100000.00 kr, expected interest 150000.00 kr";
const LOWER_TEXT = "interest on the card 150000.00 kr, expected interest 100000.00 kr";

/** A gap in both directions, in and outside the zone, and of 0. */
export const GAP_CASES: readonly TaxCardCase[] = [
  gapCase(
    "a gap above 0",
    [HIGHER, zoneOf(false)],
    `${HIGHER_TEXT}, gap 10000.00 kr in yearly tax, too much is withheld`,
  ),
  gapCase(
    "a gap below 0",
    [LOWER, zoneOf(false)],
    `${LOWER_TEXT}, gap -10000.00 kr in yearly tax, too little is withheld`,
  ),
  gapCase(
    "a gap above 0 in the zone",
    [HIGHER, zoneOf(true)],
    `${HIGHER_TEXT}, gap 7500.00 kr in yearly tax, too much is withheld`,
  ),
  gapCase(
    "a gap below 0 in the zone",
    [LOWER, zoneOf(true)],
    `${LOWER_TEXT}, gap -7500.00 kr in yearly tax, too little is withheld`,
  ),
  gapCase(
    "a gap with other rates in data/",
    [HIGHER, zoneOf(false)],
    `${HIGHER_TEXT}, gap 15000.00 kr in yearly tax, too much is withheld`,
    { rate: "30", zone_rate: "25" },
  ),
  gapCase(
    "a gap of 0",
    [interestOf(10_000_000, 10_000_000)],
    "interest on the card 100000.00 kr, expected interest 100000.00 kr, gap 0.00 kr in yearly tax",
  ),
];

/** Each reason of `unknown`, and `unknown-value` with each source. */
export const UNKNOWN_CASES: readonly TaxCardCase[] = [
  unknownCase("no interest on the card", "no-card-interest", [interestOf(null, 15_000_000)]),
  unknownCase("no expected interest", "no-expected-interest", [interestOf(10_000_000, null)]),
  unknownCase("no tax file of the income year", "missing-year", [HIGHER, incomeYearOf(YEAR + 1)]),
  unknownCase("a tax file that is a proposal", "proposal-year", [HIGHER], { status: "proposal" }),
  unknownCase(
    "an unknown rate",
    "unknown-value",
    [HIGHER, zoneOf(false)],
    { rate: UNKNOWN },
    ", data/tax/2030.json#ordinary_income.rate",
  ),
  unknownCase(
    "an unknown rate in the zone",
    "unknown-value",
    [HIGHER, zoneOf(true)],
    { zone_rate: UNKNOWN },
    ", data/tax/2030.json#ordinary_income.rate_finnmark_nord_troms",
  ),
  unknownCase(
    "an unknown scope of the deduction",
    "unknown-value",
    [HIGHER],
    { scope: "?" },
    `, ${SCOPE}`,
  ),
];

// ---- The examples ----

/** What an example of fixtures/check-command/examples.json says about the tax card. */
export type TaxCardSetup = {
  /** Both amounts or none; without them the config has no interest amounts. */
  readonly card_interest_ore?: number | null;
  readonly expected_interest_ore?: number | null;
  /** What differs from the data of the examples of src/tax, or that there is no directory `data`. */
  readonly public_data?: DataChange | "missing";
};

/** The changes of the config that an example needs for the tax card. */
export const taxEditsOf = ({
  card_interest_ore: card,
  expected_interest_ore: expected,
}: TaxCardSetup): readonly Edit[] =>
  card === undefined || expected === undefined ? [] : [interestOf(card, expected)];

/** Makes the directory `data` of an example, and gives its path. */
export function exampleDataDir(setup: Setup, { public_data }: TaxCardSetup): string {
  if (public_data === "missing") return missingDataDir(setup);
  if (public_data !== undefined) putData(setup, public_data);
  return dataDirOf(setup);
}
