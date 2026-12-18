// The wire format of the preview routes (SPEC § Interactive pages, Wire format; T039). Types only, used by
// the server and by the client code. Not exported from index.ts.

/** One amount: integer øre to draw with, and the server's display text. */
export type WireAmount = {
  /** A safe integer; null when the planner's value is null. Used only for chart geometry. */
  readonly ore: number | null;
  /**
   * `formatKroner` of the value, or `formatKronerDifference` for a row's `difference` (T043); "-" when
   * `ore` is null. The only text shown for this amount.
   */
  readonly text: string;
};

/** One row of the key-figures table. A side is null where it has no such value (an empty cell). */
export type WireRow = {
  /** The compare page's `<path>` without the side, e.g. "budget.categories.cat-food.amount". */
  readonly key: string;
  /** The row heading as plain text (a category label is the planner's label). */
  readonly heading: string;
  readonly baseline: WireAmount | null;
  readonly scenario: WireAmount | null;
  readonly difference: WireAmount | null;
  /** True when the scenario's line is edited (locked); false for every row that is not a budget line. */
  readonly edited: boolean;
  /** True for the rows the budget chart draws. */
  readonly inBudgetChart: boolean;
};

/** One lending check on one side. */
export type WireCheck = {
  /** `<rule>` or `<rule>.<subject>`, as in the compare page's `lending` paths. */
  readonly key: string;
  /** `<rule>` or `<rule>: <subject>`. */
  readonly heading: string;
  readonly status: "pass" | "fail" | "unknown" | "not-applicable";
  readonly reason: "unknown-fact" | "other-debt" | null;
  readonly limit: WireAmount;
  readonly actual: WireAmount;
};

/** A field error, the same rule text as the form's message; never the typed value. */
export type WireFieldError = { readonly field: string; readonly message: string };

/**
 * What an edit can change on the compare page, as that page would show it after saving the edits (SPEC
 * § Scenario page, Live updates; T046).
 */
export type WireLive = {
  /** The fingerprint of the baseline used, to compare with the form's `data-baseline`. */
  readonly baseline: string;
  /** True when the typed edits are the stored edits: the same locked lines with exactly the same øre. */
  readonly saved: boolean;
  /** The summary band's second figure. */
  readonly figure: {
    readonly heading: string;
    /** `data-summary` of the amount, and its text. */
    readonly amountPath: string;
    readonly amount: string;
    readonly caption: string;
    /** `data-summary` of the difference, and its text. */
    readonly differencePath: string;
    readonly difference: string;
  };
  /** The rows of the budget bars that are shown, in order. */
  readonly bars: readonly { readonly heading: string; readonly sides: readonly WireBar[] }[];
  /** One per line of the edits form, in order. */
  readonly lines: readonly WireLine[];
  /** The cells of "Budget a month" that an edit can change. */
  readonly table: readonly WireCell[];
};

/** One side of a row of the budget bars. The positions are per cent texts such as "37.7%", for geometry only. */
export type WireBar = {
  readonly side: "baseline" | "scenario";
  /** The `data-bar` value. */
  readonly path: string;
  /** The whole text, for example "Scenario: 4 000 kr". */
  readonly text: string;
  readonly axis: string;
  readonly x: string;
  readonly width: string;
};

/** A line of the edits form. */
export type WireLine = {
  /** The input's name: "savings" or "category.<id>". */
  readonly name: string;
  /** The text for "In the scenario"; also the `placeholder` when `edited` is false. */
  readonly text: string;
  readonly edited: boolean;
};

/** A cell of "Budget a month". */
export type WireCell = {
  /** The `data-value`. */
  readonly path: string;
  readonly text: string;
  /** Whether the cell has `data-edited` and the "edited" note. */
  readonly edited: boolean;
};

/** Every JSON body of the routes in this section. */
export type PreviewResponse =
  | {
      readonly kind: "result";
      /** The stored revision the preview was computed from. */
      readonly revision: number;
      readonly rows: readonly WireRow[];
      readonly lending: {
        readonly baseline: readonly WireCheck[];
        readonly scenario: readonly WireCheck[];
      };
      /** The yearly interest-deduction estimate; null when the planner says unknown. */
      readonly deduction: WireAmount | null;
      /** There exactly in a `preview-edits` result (T046). */
      readonly live?: WireLive;
    }
  /** The planner rejected the scenario; the same lines as the compare page shows. */
  | { readonly kind: "planner-error"; readonly revision: number; readonly lines: readonly string[] }
  /** The baseline is missing or broken; the same lines as § Pages, Baseline errors. */
  | { readonly kind: "baseline-error"; readonly lines: readonly string[] }
  | { readonly kind: "field-errors"; readonly errors: readonly WireFieldError[] }
  | {
      readonly kind: "refused";
      readonly reason:
        | "session"
        | "csrf"
        | "media-type"
        | "too-large"
        | "not-found"
        | "revision"
        | "conflict"
        | "unreadable"
        | "internal";
    };

/** The reason of a `refused` answer. */
export type RefusedReason = Extract<PreviewResponse, { kind: "refused" }>["reason"];
