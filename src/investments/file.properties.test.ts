// T140 investments: property tests for every invariant of a file (src/investments/SPEC.md § Invariants › File; acceptance
// criterion IF12), over files of 1 to 40 rows for 1 to 5 funds and stored lists of 0 to 40 documents, with corrections,
// withdrawals and renamed funds. Each property counts the kinds of case it met, and requires at least one of each.
// Every fund, day and amount is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  anyFileArb,
  byTextRule,
  type GeneratedFile,
  newNamesOf,
  rightFileArb,
  textOf,
  verdictsOf,
} from "../../tests/helpers/investment-file-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  countingIds,
  type FileResult,
  fileOf,
  HEADER,
  readFile,
  utf8,
  WRONG_ROWS,
  wrongRows,
} from "../../tests/helpers/investment-files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { countedOf, stored } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { unwrap } from "../../tests/helpers/money.js"; // also the fixed fast-check seed
import { parseMoney } from "../core/index.js";
import type { InvestmentDocument, InvestmentDraft } from "./index.js";
import { createInvestmentDocument, readInvestmentFile, readInvestments } from "./index.js";

const RUNS = { numRuns: 300 };
const TIME_LIMIT = 60_000;

const fileTextOf = ({ rows }: GeneratedFile): string => fileOf(...rows.map(textOf));

/** The generated file against its stored documents; the test fails when it is refused. */
function readRight(file: GeneratedFile) {
  const documents = file.drafts.map(stored);
  return { documents, value: unwrap(readFile(fileTextOf(file), documents, file.today).result) };
}

/** A fund that counts had another name before. */
const hasRenamedFund = (drafts: readonly InvestmentDraft[]): boolean =>
  countedOf(drafts).funds.some(({ fundId, name }) =>
    drafts.some(
      (d) =>
        d.kind === "fund" &&
        d.fundId === fundId &&
        d.fund !== null &&
        byTextRule(d.fund.name) !== byTextRule(name),
    ),
  );

const isEntry = (document: InvestmentDocument): boolean => document.kind !== "fund";

/** The fund, kind, day and amount of an entry. */
function partsOf(document: InvestmentDocument) {
  if (document.kind === "opening" && document.opening !== null) {
    const { day, paidIn } = document.opening;
    return { fundId: document.fundId, kind: "opening", day, amount: paidIn };
  }
  if (document.kind === "movement" && document.movement !== null) {
    const { fundId, type, day, amount } = document.movement;
    return { fundId, kind: type, day, amount };
  }
  if (document.kind === "value")
    return {
      fundId: document.fundId,
      kind: "value",
      day: document.day,
      amount: document.value,
    };
  throw new Error("test: a file adds no withdrawal");
}

describe("IF12 invariants of a file", () => {
  it(
    "the result is ok, or it names exactly the wrong rows and has no document",
    () => {
      const met = tally(
        "ok",
        "day-in-future",
        "ambiguous-fund",
        "former-fund",
        "repeated",
        "differs-from-stored",
        "1 row",
        "40 rows",
        "5 funds",
        "no documents",
        "40 documents",
        "a renamed fund",
      );
      fc.assert(
        fc.property(fc.oneof(anyFileArb, rightFileArb), (file) => {
          const { drafts, today, rows } = file;
          const wrong = verdictsOf(rows, drafts, today).flatMap((verdict, i) =>
            typeof verdict === "object" && "rule" in verdict
              ? [[i + 2, verdict.rule] as const]
              : [],
          );
          const { result, calls } = readFile(fileTextOf(file), drafts.map(stored), today);
          if (wrong.length === 0) {
            expect(result).toMatchObject({ ok: true });
            met.count("ok");
          } else {
            expect({ result, calls }).toStrictEqual({ result: wrongRows(...wrong), calls: 0 });
            for (const [, rule] of wrong) met.count(rule as Parameters<typeof met.count>[0]);
          }
          if (rows.length === 1) met.count("1 row");
          if (rows.length === 40) met.count("40 rows");
          if (new Set(rows.map(({ name }) => byTextRule(name))).size === 5) met.count("5 funds");
          if (drafts.length === 0) met.count("no documents");
          if (drafts.length === 40) met.count("40 documents");
          if (hasRenamedFund(drafts)) met.count("a renamed fund");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "a file with one wrong row adds nothing, wherever the row is",
    () => {
      const met = tally(...new Set(WRONG_ROWS.map(([rule]) => rule)), "first", "last", "between");
      const inputArb = rightFileArb.chain((file) =>
        fc.record({
          file: fc.constant(file),
          at: fc.nat({ max: file.rows.length }),
          wrong: fc.constantFrom(...WRONG_ROWS),
        }),
      );
      fc.assert(
        fc.property(inputArb, ({ file, at, wrong: [rule, row] }) => {
          // The day-in-future of the table is one only for the `today` of the examples.
          const line = rule === "day-in-future" ? row.replace("2030-07-01", "9999-12-31") : row;
          fc.pre(rule !== "day-in-future" || file.today !== "9999-12-31");
          const lines = file.rows.map(textOf).toSpliced(at, 0, line);
          expect(readFile(fileOf(...lines), file.drafts.map(stored), file.today)).toStrictEqual({
            result: wrongRows([at + 2, rule]),
            calls: 0,
          });
          met.count(rule);
          met.count(at === 0 ? "first" : at === file.rows.length ? "last" : "between");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "each document is what createInvestmentDocument gives for it, and readInvestments accepts all of them",
    () => {
      const met = tally("fund", "opening", "movement", "value", "nothing new");
      fc.assert(
        fc.property(rightFileArb, (file) => {
          const { documents, value } = readRight(file);
          const all: InvestmentDocument[] = [...documents];
          for (const document of value.documents) {
            const { version, ...draft } = document;
            expect(version).toBe(1);
            const current = unwrap(readInvestments(all));
            expect(createInvestmentDocument(draft, current, file.today)).toStrictEqual({
              ok: true,
              value: document,
            });
            all.push(document);
            met.count(document.kind);
          }
          expect(readInvestments(all)).toMatchObject({ ok: true });
          if (value.documents.length === 0) met.count("nothing new");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "the same file against the longer list adds nothing, and every row is skipped",
    () => {
      const met = tally("added before", "stored", "corrected");
      fc.assert(
        fc.property(rightFileArb, (file) => {
          const { documents, value } = readRight(file);
          const longer = [...documents, ...value.documents];
          const { result, calls } = readFile(fileTextOf(file), longer, file.today);
          const again = unwrap(result);
          expect({ ...again, skipped: again.skipped.map(({ row }) => row), calls }).toStrictEqual({
            documents: [],
            newFunds: [],
            skipped: file.rows.map((_row, i) => i + 2),
            calls: 0,
          });
          if (value.documents.length > 0) met.count("added before");
          for (const { reason } of again.skipped) met.count(reason);
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "everything that counted before still counts afterwards, unchanged and in the same order",
    () => {
      const met = tally("a fund gets more entries", "a new fund", "an opening stays");
      fc.assert(
        fc.property(rightFileArb, (file) => {
          const { value } = readRight(file);
          const before = countedOf(file.drafts).funds;
          const after = countedOf([...file.drafts, ...value.documents]).funds;
          const kept = before.map((fund, i) => {
            const now = after[i];
            if (now === undefined) return null;
            const ids = new Set(fund.movements.map(({ movementId }) => movementId));
            const days = new Set(fund.values.map(({ day }) => day));
            const count = now.movements.length + now.values.length;
            if (count > ids.size + days.size) met.count("a fund gets more entries");
            if (fund.opening !== null) met.count("an opening stays");
            return {
              ...now,
              opening: fund.opening === null ? null : now.opening,
              movements: now.movements.filter(({ movementId }) => ids.has(movementId)),
              values: now.values.filter(({ day }) => days.has(day)),
            };
          });
          expect(kept).toStrictEqual(before);
          // The funds that are added come after the others, and no other fund appears.
          const others = after.slice(before.length);
          expect(others.map(({ name }) => name)).toStrictEqual(value.newFunds);
          if (others.length > 0) met.count("a new fund");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "each row is skipped for the reason of the SPEC, or gives one entry with its fund, kind, day and amount",
    () => {
      const met = tally("stored", "corrected", "opening", "movement", "value", "no amount");
      fc.assert(
        fc.property(rightFileArb, (file) => {
          const { value } = readRight(file);
          const { rows, drafts, today } = file;
          const entries = value.documents.filter(isEntry);
          expect(rows).toHaveLength(value.skipped.length + entries.length);

          const verdicts = verdictsOf(rows, drafts, today);
          expect(value.skipped).toStrictEqual(
            verdicts.flatMap((verdict, i) =>
              typeof verdict === "object" ? [{ row: i + 2, ...verdict }] : [],
            ),
          );
          for (const { reason } of value.skipped) met.count(reason);

          const current = countedOf(drafts).funds;
          const newNames = newNamesOf(rows, current);
          expect(value.newFunds).toStrictEqual(newNames);
          const nameOfFund = new Map(
            [...current, ...countedOf(value.documents.filter((d) => !isEntry(d))).funds].map(
              ({ fundId, name }) => [fundId, byTextRule(name)],
            ),
          );
          const expected = rows
            .filter((_row, i) => verdicts[i] === "new")
            .map(({ name, kind, day, text }) => ({
              name: byTextRule(name),
              kind,
              day,
              amount: text === "" ? null : unwrap(parseMoney(text.replace(",", "."))),
            }));
          const given = entries.map((document) => {
            const { fundId, ...parts } = partsOf(document);
            return { name: nameOfFund.get(fundId), ...parts };
          });
          expect(given).toStrictEqual(expected);
          for (const { kind } of entries) if (kind !== "fund") met.count(kind);
          if (expected.some(({ amount }) => amount === null)) met.count("no amount");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "a byte order mark, CRLF, and spaces or tabs around a field change nothing; an empty line only line numbers",
    () => {
      const met = tally("ok", "refused", "directly after the header", "at the end", "skipped row");
      const spaceArb = fc.constantFrom("", " ", "\t", "  ", " \t ");
      const inputArb = fc.oneof(anyFileArb, rightFileArb).chain((file) =>
        fc.record({
          file: fc.constant(file),
          mark: fc.constantFrom("", "\uFEFF"),
          end: fc.constantFrom("\n", "\r\n"),
          spaces: fc.array(spaceArb, { minLength: 1, maxLength: 9 }),
          at: fc.nat({ max: file.rows.length }),
          empty: fc.constantFrom("", ";;;", " ", "\t;"),
        }),
      );
      /** The result with each line number after line `at + 1` one higher. */
      const moved = (result: FileResult, at: number): FileResult => {
        const move = <T extends { readonly row: number }>(list: readonly T[]): T[] =>
          list.map((x) => ({ ...x, row: x.row > at + 1 ? x.row + 1 : x.row }));
        if (result.ok)
          return { ok: true, value: { ...result.value, skipped: move(result.value.skipped) } };
        if (result.error.kind !== "rows") return result;
        return { ok: false, error: { kind: "rows", rows: move(result.error.rows) } };
      };
      fc.assert(
        fc.property(inputArb, ({ file, mark, end, spaces, at, empty }) => {
          const { drafts, today, rows } = file;
          const read = (text: string) => readFile(text, drafts.map(stored), today);
          const plain = read(fileTextOf(file));
          let used = 0;
          const space = () => spaces[used++ % spaces.length] ?? "";
          const lines = [HEADER, ...rows.map(textOf)].map((line) =>
            line
              .split(";")
              .map((field) => space() + field + space())
              .join(";"),
          );
          expect(read(mark + lines.map((line) => line + end).join(""))).toStrictEqual(plain);

          const longer = read(fileOf(...rows.map(textOf).toSpliced(at, 0, empty)));
          expect(longer).toStrictEqual({ ...plain, result: moved(plain.result, at) });
          met.count(plain.result.ok ? "ok" : "refused");
          if (at === 0) met.count("directly after the header");
          if (at === rows.length) met.count("at the end");
          if (plain.result.ok && plain.result.value.skipped.length > 0) met.count("skipped row");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "pure: the same arguments and ids give the same result, and no argument is changed",
    () => {
      const met = tally("ok", "refused");
      fc.assert(
        fc.property(fc.oneof(anyFileArb, rightFileArb), (file) => {
          const bytes = utf8(fileTextOf(file));
          const documents = structuredClone(file.drafts.map(stored));
          const read = () => readInvestmentFile(bytes, documents, file.today, countingIds().newId);
          const first = read();
          expect(Buffer.compare(bytes, utf8(fileTextOf(file)))).toBe(0);
          expect(documents).toStrictEqual(file.drafts.map(stored));
          // Another file in between leaves nothing behind.
          readFile(fileOf("Example fund A;value;2030-01-31;1100"));
          expect(read()).toStrictEqual(first);
          met.count(first.ok ? "ok" : "refused");
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});
