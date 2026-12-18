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
