// Helpers for the tests of the alert for the tax-card gap (T104; src/alerts/SPEC.md § Tax-card gap). Test code only;
// nothing here is the implementation. The two texts and the form of the key as the SPEC states them, builders for
// results of src/tax, and the examples T1 to T10. All data is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/alerts
import type { Alert, AlertConditions } from "../../src/alerts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { Money } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/tax
import type { TaxCardGap, TaxCardGapUnknown } from "../../src/tax/index.js";
import { m } from "./ingest.js";
import { readJson } from "./json.js";
import { gapResult, settings, unknownResult, YEAR } from "./tax-card-gap.js";

/** The two texts (SPEC § Tax-card gap, Texts). */
export const TAX_TEXT = {
  "too much":
    "The tax card counts on less interest than expected, so it may withhold too much tax. To see it: pnpm finance:check --show-amounts",
  "too little":
    "The tax card counts on more interest than expected, so it may withhold too little tax. To see it: pnpm finance:check --show-amounts",
} as const;

export type Withheld = keyof typeof TAX_TEXT;

/** The threshold of the examples, in øre. */
export const THRESHOLD: Money = m(200_000);

/** The year and the two interest amounts in øre: together they name the condition. */
export type Interest = {
  readonly year?: number;
  readonly card: number;
  readonly expected: number;
};

export const taxKey = ({ year = YEAR, card, expected }: Interest): string =>
  `tax-card-gap:${String(year)}:${String(card)}:${String(expected)}`;

export const NONE: AlertConditions = { due: [], over: [] };

/** The one alert for these amounts, as the whole result of `taxCardAlerts`. */
export const oneAlert = (withheld: Withheld, interest: Interest): AlertConditions => {
  const alert: Alert = { key: taxKey(interest), text: TAX_TEXT[withheld] };
  return { due: [alert], over: [] };
};

/** A result of src/tax with a gap in øre; `zone` changes only its sources. */
export const taxGap = (
  { year = YEAR, card, expected }: Interest,
  gap: number,
  zone = false,
): TaxCardGap =>
  gapResult(settings(card, expected, { income_year: year, finnmark_zone: zone }), gap);

/** Every reason of an unknown gap; the type makes sure that no kind is missing. */
export const UNKNOWN_REASONS: readonly TaxCardGapUnknown[] = Object.values({
  "no-card-interest": { kind: "no-card-interest" },
  "no-expected-interest": { kind: "no-expected-interest" },
  "missing-year": { kind: "missing-year" },
  "proposal-year": { kind: "proposal-year" },
  "unknown-value": { kind: "unknown-value", source: "data/tax/2030.json#ordinary_income.rate" },
} satisfies {
  readonly [K in TaxCardGapUnknown["kind"]]: Extract<TaxCardGapUnknown, { readonly kind: K }>;
});

// ---- Examples ----

type RawAlert = { readonly key: string; readonly withheld: Withheld };
type RawExample = { readonly name: string; readonly threshold_ore?: number } & (
  | {
      readonly card_ore: number;
      readonly expected_ore: number;
      readonly gap_ore: number;
      readonly alert: RawAlert | null;
    }
  | { readonly unknown: "no-card-interest"; readonly alert: null }
);

const FILE = readJson("fixtures/alerts/tax-card-alert-examples.json") as unknown as {
  readonly year: number;
  readonly threshold_ore: number;
  readonly examples: readonly RawExample[];
};

export const TAX_CARD_EXAMPLES = FILE.examples.map((e) => ({
  name: e.name,
  gap:
    "unknown" in e
      ? unknownResult({ kind: e.unknown }, FILE.year)
      : taxGap({ year: FILE.year, card: e.card_ore, expected: e.expected_ore }, e.gap_ore),
  threshold: m(e.threshold_ore ?? FILE.threshold_ore),
  expected: {
    due: e.alert === null ? [] : [{ key: e.alert.key, text: TAX_TEXT[e.alert.withheld] }],
    over: [],
  } satisfies AlertConditions,
}));
