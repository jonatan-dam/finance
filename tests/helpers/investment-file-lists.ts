// Generated files with entries for the property tests of src/investments (T140; src/investments/SPEC.md § Invariants ›
// File): 1 to 40 rows for 1 to 5 funds, against the stored lists of `investment-lists.ts`, and what the SPEC says of
// each row. Test code only; nothing here is the implementation. Every fund, id, day and amount is synthetic.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { ore, toDecimalString } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/investments
import type {
  InvestmentDraft,
  InvestmentFund,
  InvestmentRowRule,
} from "../../src/investments/index.js";
import { DAYS, listArb, lookedUp } from "./investment-lists.js";
import { LARGEST } from "./investments.js";

const KINDS = ["opening", "purchase", "sale", "payout", "value"] as const;

/** One row, with its fields as they stand in the file. */
export type Row = {
  readonly name: string;
  readonly kind: (typeof KINDS)[number];
  readonly day: IsoDate;
  /** The text of the amount, and the number of øre that it means; null for an empty one. */
  readonly text: string;
  readonly amount: number | null;
};

export const textOf = ({ name, kind, day, text }: Row): string => [name, kind, day, text].join(";");

/** What the SPEC says of a row: the rule that it breaks, why it is skipped, or that it is new. */
export type Verdict =
  { readonly rule: InvestmentRowRule } | { readonly reason: "stored" | "corrected" } | "new";

// ---- What the SPEC says ----

/** A name by the text rule. */
export const byTextRule = (name: string): string => name.normalize("NFC").trim();

type Content = Omit<Row, "name" | "text"> & { readonly fundId: string };

/** The content of an entry with content, as a row of its fund has it; null for a fund and for a withdrawal. */
function contentOf(draft: InvestmentDraft): Content | null {
  if (draft.kind === "opening" && draft.opening !== null) {
    const { day, paidIn } = draft.opening;
    return { fundId: draft.fundId, kind: "opening", day, amount: paidIn };
  }
  if (draft.kind === "movement" && draft.movement !== null) {
    const { fundId, type, day, amount } = draft.movement;
    return { fundId, kind: type, day, amount };
  }
  if (draft.kind === "value" && draft.value !== null)
    return { fundId: draft.fundId, kind: "value", day: draft.day, amount: draft.value };
  return null;
}

const isSame = (a: Content | null, b: Content): boolean =>
  a !== null &&
  a.fundId === b.fundId &&
  a.kind === b.kind &&
  a.day === b.day &&
  a.amount === b.amount;

/** § Entries that are stored already, for an opening or a value of a stored fund. */
function verdictByKey(row: Content, drafts: readonly InvestmentDraft[]): Verdict {
  const older = drafts.filter(
    (d) =>
      d.kind === row.kind && d.fundId === row.fundId && (d.kind !== "value" || d.day === row.day),
  );
  const last = older.at(-1);
  const counting = last === undefined ? null : contentOf(last);
  if (isSame(counting, row)) return { reason: "stored" };
  if (older.some((d) => isSame(contentOf(d), row))) return { reason: "corrected" };
  return counting === null ? "new" : { rule: "differs-from-stored" };
}

/** § Entries that are stored already, for a movement of a stored fund with `before` equal rows before it. */
function verdictByCount(row: Content, drafts: readonly InvestmentDraft[], before: number): Verdict {
  const movements = drafts.filter((d) => d.kind === "movement");
  const everIds = new Set(
    movements.filter((d) => isSame(contentOf(d), row)).map(({ movementId }) => movementId),
  );
  const counting = [...everIds].filter((id) => {
    const last = movements.findLast(({ movementId }) => movementId === id);
    return last !== undefined && isSame(contentOf(last), row);
  });
  if (before < counting.length) return { reason: "stored" };
  return before < everIds.size ? { reason: "corrected" } : "new";
}

/** Rules 6 and 8 to 11 of § Rules for a row, for rows that meet the others, and what is stored already. */
export function verdictsOf(
  rows: readonly Row[],
  drafts: readonly InvestmentDraft[],
  today: IsoDate,
): Verdict[] {
  const { funds } = lookedUp(drafts);
  /** The rows that meet rules 1 to 9; the id of a new fund is its name with a mark that no id has. */
  const earlier: Content[] = [];
  return rows.map((row): Verdict => {
    if (row.day > today) return { rule: "day-in-future" };
    const name = byTextRule(row.name);
    const meant = funds.filter((f) => byTextRule(f.name) === name);
    if (meant.length > 1) return { rule: "ambiguous-fund" };
    const [fund] = meant;
    const isFormer = drafts.some(
      (d) => d.kind === "fund" && d.fund !== null && byTextRule(d.fund.name) === name,
    );
    if (fund === undefined && isFormer) return { rule: "former-fund" };
    const { kind, day, amount } = row;
    const content = { fundId: fund?.fundId ?? `new ${name}`, kind, day, amount };
    const before = earlier.filter((e) => e.fundId === content.fundId && e.kind === kind);
    earlier.push(content);
    if (kind === "opening" || kind === "value") {
      const isRepeated = before.some((e) => kind === "opening" || e.day === day);
      return isRepeated ? { rule: "repeated" } : verdictByKey(content, drafts);
    }
    return verdictByCount(content, drafts, before.filter((e) => isSame(e, content)).length);
  });
}

/** The names of the funds that right rows add, in the order of their first row. */
export function newNamesOf(
  rows: readonly Row[],
  funds: readonly InvestmentFund[],
): readonly string[] {
  const names = new Set(rows.map(({ name }) => byTextRule(name)));
  return [...names].filter((name) => !funds.some((f) => byTextRule(f.name) === name));
}

// ---- Generated files ----

/** Five names that no generated list has, so that a file against an empty list can be for 5 funds too. */
const NEW_NAMES = [
  "Example fund N",
  "example fund a",
  "\u00C5ngstrom new",
  "n".repeat(100),
  "Example  fund A",
] as const;
/** A fund that no generated list and no other row has. */
const LONE_ROW: Row = {
  name: "Example fund for a lone row",
  kind: "purchase",
  day: "2030-01-10",
  text: "500",
  amount: 50_000,
};

/** A text for the amount in each form that § Form of the file allows. */
function amountText(amount: number, form: number): string {
  const [kroner = "", decimals = ""] = toDecimalString(ore(amount)).split(".");
  const separator = form % 2 === 0 ? "," : ".";
  const shortest = decimals === "00" ? "" : separator + decimals.replace(/0$/, "");
  const texts = [
    shortest === "" ? kroner : kroner + shortest,
    kroner + separator + decimals,
    kroner.padStart(12, "0") + shortest,
  ];
  return texts[form % texts.length] ?? kroner;
}

type Seed = Omit<Row, "text">;

const amountArb = (least: 0 | 1) =>
  fc.oneof(
    { weight: 6, arbitrary: fc.integer({ min: least, max: 300_000 }) },
    { weight: 1, arbitrary: fc.integer({ min: least, max: LARGEST }) },
    { weight: 1, arbitrary: fc.constantFrom(least, LARGEST) },
  );

const freshRowArb = (names: readonly string[]): fc.Arbitrary<Seed> =>
  fc.constantFrom(...KINDS).chain((kind) =>
    fc.record({
      name: fc.constantFrom(...names),
      kind: fc.constant(kind),
      day: fc.oneof(
        { weight: 9, arbitrary: fc.constantFrom(...DAYS.slice(0, 5)) },
        { weight: 1, arbitrary: fc.constantFrom(...DAYS.slice(5)) },
      ),
      amount:
        kind === "opening"
          ? fc.option(amountArb(0), { nil: null, freq: 3 })
          : amountArb(kind === "value" ? 0 : 1),
    }),
  );

/** Rows with the content of stored documents, older ones too, under each of the names that their fund ever had. */
function storedRows(drafts: readonly InvestmentDraft[], names: readonly string[]): Seed[] {
  return drafts.flatMap((draft) => {
    const content = contentOf(draft);
    if (content === null) return [];
    const { fundId, ...rest } = content;
    const ever = drafts.flatMap((d) =>
      d.kind === "fund" && d.fundId === fundId && d.fund !== null ? [d.fund.name] : [],
    );
    return names.filter((name) => ever.includes(name)).map((name) => ({ name, ...rest }));
  });
}

/** 1 to 40 rows for these funds; about half of them are stored already or were. */
const rowsArb = (
  drafts: readonly InvestmentDraft[],
  names: readonly string[],
): fc.Arbitrary<Row[]> => {
  const known = storedRows(drafts, names);
  const seedArb =
    known.length === 0
      ? freshRowArb(names)
      : fc.oneof(freshRowArb(names), fc.constantFrom(...known));
  const rowArb = fc
    .record({ seed: seedArb, form: fc.nat({ max: 5 }), decomposed: fc.boolean() })
    .map(
      ({ seed, form, decomposed }): Row => ({
        ...seed,
        name: decomposed ? seed.name.normalize("NFD") : seed.name,
        text: seed.amount === null ? "" : amountText(seed.amount, form),
      }),
    );
  return fc.oneof(
    fc.array(rowArb, { minLength: 1, maxLength: 40, size: "max" }),
    fc.array(rowArb, { minLength: 1, maxLength: 6 }),
    fc.array(rowArb, { minLength: 40, maxLength: 40 }),
  );
};

export type GeneratedFile = {
  readonly drafts: readonly InvestmentDraft[];
  readonly today: IsoDate;
  readonly rows: readonly Row[];
};

/** Few names, one of them in two Unicode forms, so that funds share a name and take over that of another. */
const FEW_NAMES = [
  "Example fund A",
  "Example fund B",
  "Example fund e\u0301",
  "Example fund \u00E9",
] as const;

/** A stored list; in about half of them the funds have only a few names between them. */
const storedArb: fc.Arbitrary<readonly InvestmentDraft[]> = listArb.chain(({ drafts }) =>
  fc.oneof(
    fc.constant(drafts),
    fc
      .array(fc.constantFrom(...FEW_NAMES), { minLength: drafts.length, maxLength: drafts.length })
      .map((names) =>
        drafts.map((draft, i): InvestmentDraft => {
          const name = names[i];
          if (draft.kind !== "fund" || draft.fund === null || name === undefined) return draft;
          return { ...draft, fund: { ...draft.fund, name } };
        }),
      ),
  ),
);

/** A stored list, `today`, and rows that meet every rule that does not depend on `today` or on another entry. */
export const anyFileArb: fc.Arbitrary<GeneratedFile> = storedArb.chain((drafts) => {
  const stored = drafts.flatMap((d) => (d.kind === "fund" && d.fund !== null ? [d.fund.name] : []));
  // A name with one of these cannot be in a file.
  const writable = [...new Set(stored)].filter((name) => !/[;"]/.test(name));
  return fc
    .shuffledSubarray([...writable, ...NEW_NAMES], { minLength: 1, maxLength: 5 })
    .chain((names) =>
      fc.record({
        drafts: fc.constant(drafts),
        today: fc.constantFrom("2030-02-28", "2030-06-30", "9999-12-31"),
        rows: rowsArb(drafts, names),
      }),
    );
});

/** The same, without the wrong rows: the SPEC accepts the file. */
export const rightFileArb: fc.Arbitrary<GeneratedFile> = anyFileArb.map(
  ({ drafts, today, rows }) => {
    const verdicts = verdictsOf(rows, drafts, today);
    const right = rows.filter((_row, i) => {
      const verdict = verdicts[i];
      return verdict === "new" || (verdict !== undefined && "reason" in verdict);
    });
    return { drafts, today, rows: right.length === 0 ? [LONE_ROW] : right };
  },
);
