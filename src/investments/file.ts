// A whole file against the stored documents (SPEC.md § File, T140): accepted as a whole or not at all, and it only adds.
import type { IsoDate, MoneyResult } from "../core/index.js";
import { isDay } from "./dates.js";
import { createInvestmentDocument, readInvestments } from "./entries.js";
import { type FileLine, fileRows } from "./file-form.js";
import { type FileRow, parseRow } from "./file-row.js";
import { movementContent, type StoredEntries, storedEntries } from "./file-stored.js";
import { isId } from "./rules.js";
import type {
  InvestmentDocument,
  InvestmentDraft,
  InvestmentFileError,
  InvestmentFileResult,
  InvestmentRowRule,
  Investments,
} from "./types.js";

// ---- Rows against what is stored ----

/** A row that adds an entry. `fundId` is null when the file adds the fund. */
type NewRow = { readonly fundId: string | null; readonly row: FileRow };

type JudgedRows = {
  readonly wrong: { readonly row: number; readonly rule: InvestmentRowRule }[];
  readonly skipped: InvestmentFileResult["skipped"][number][];
  readonly added: NewRow[];
};

/** The key of an opening or a value in the file, null for a movement. A name can hold ";", so it stands last. */
function keyInFile({ name, kind, day }: FileRow): string | null {
  if (kind === "opening") return `opening;${name}`;
  return kind === "value" ? `value;${day};${name}` : null;
}

/** Rules 1 to 11 for every row, in the order of the file. */
function judgeRows(lines: readonly FileLine[], stored: StoredEntries, today: IsoDate): JudgedRows {
  const judged: JudgedRows = { wrong: [], skipped: [], added: [] };
  const keys = new Set<string>();
  const movementRows = new Map<string, number>();

  const stateOf = (fundId: string, row: FileRow) => {
    if (row.kind === "opening" || row.kind === "value") return stored.entryState(fundId, row);
    const content = movementContent(fundId, row.kind, row.day, row.amount);
    const earlier = movementRows.get(content) ?? 0;
    movementRows.set(content, earlier + 1);
    return stored.movementState(fundId, row, earlier);
  };

  const judge = (text: string): InvestmentRowRule | "stored" | "corrected" | NewRow => {
    const row = parseRow(text, today);
    if (typeof row === "string") return row;
    const fund = stored.fundNamed(row.name);
    if (!fund.ok) return fund.rule;
    const key = keyInFile(row);
    if (key !== null) {
      if (keys.has(key)) return "repeated";
      keys.add(key);
    }
    const state = fund.fundId === null ? "new" : stateOf(fund.fundId, row);
    if (state === "differs") return "differs-from-stored";
    return state === "new" ? { fundId: fund.fundId, row } : state;
  };

  for (const { row, text } of lines) {
    const outcome = judge(text);
    if (typeof outcome !== "string") judged.added.push(outcome);
    else if (outcome === "stored" || outcome === "corrected")
      judged.skipped.push({ row, reason: outcome });
    else judged.wrong.push({ row, rule: outcome });
  }
  return judged;
}

// ---- Documents ----

/** `newId` with a check of each id at once. One set serves funds and movements. Fixed messages: no id in them. */
function checkedIds(newId: () => string, stored: ReadonlySet<string>): () => string {
  const used = new Set(stored);
  return () => {
    const id = newId();
    if (!isId(id)) throw new TypeError("newId gave something that is not an id");
    if (used.has(id)) throw new TypeError("newId gave an id that is used already");
    used.add(id);
    return id;
  };
}

/** The document for a draft that is known to meet the entry rules. */
function documentOf(
  draft: InvestmentDraft,
  current: Investments,
  today: IsoDate,
): InvestmentDocument {
  const made = createInvestmentDocument(draft, current, today);
  // Cannot happen after the rules for a row. An entry is never left out without a sign.
  if (!made.ok) throw new Error("a row that meets the rules gave no document");
  return made.value;
}

function entryDraft(fundId: string, row: FileRow, nextId: () => string): InvestmentDraft {
  const { day } = row;
  switch (row.kind) {
    case "opening":
      return { kind: "opening", fundId, opening: { day, paidIn: row.amount } };
    case "value":
      return { kind: "value", fundId, day, value: row.amount };
    default:
      return {
        kind: "movement",
        movementId: nextId(),
        movement: { fundId, type: row.kind, day, amount: row.amount },
      };
  }
}

/** First the new funds, in the order of their first row, and then the entries, in the order of the rows. */
function documentsFor(
  added: readonly NewRow[],
  documents: readonly InvestmentDocument[],
  current: Investments,
  today: IsoDate,
  nextId: () => string,
): Pick<InvestmentFileResult, "documents" | "newFunds"> {
  /** The id of each new fund, by name. */
  const newFunds = new Map<string, string>();
  const funds: InvestmentDocument[] = [];
  for (const { fundId, row } of added) {
    if (fundId !== null || newFunds.has(row.name)) continue;
    const id = nextId();
    newFunds.set(row.name, id);
    const fund = { name: row.name, group: null };
    funds.push(documentOf({ kind: "fund", fundId: id, fund }, current, today));
  }

  const withFunds = readInvestments([...documents, ...funds]);
  if (!withFunds.ok) throw new Error("the stored documents with the new funds are not valid");
  const entries = added.map(({ fundId, row }) => {
    const id = fundId ?? newFunds.get(row.name);
    if (id === undefined) throw new Error("a row has no fund");
    return documentOf(entryDraft(id, row, nextId), withFunds.value, today);
  });
  return { documents: [...funds, ...entries], newFunds: [...newFunds.keys()] };
}

// ---- The whole file ----

/** Throws a TypeError for a wrong argument. Fixed messages: no value in them. */
function checkArguments(bytes: unknown, documents: unknown, today: unknown, newId: unknown): void {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("bytes is not a Uint8Array");
  if (!Array.isArray(documents)) throw new TypeError("documents is not an array");
  if (!isDay(today)) throw new TypeError("today is not a valid calendar date");
  if (typeof newId !== "function") throw new TypeError("newId is not a function");
}

/** Check a whole file against the stored documents, and make the documents to add. `newId` gives a new random id at each call. */
export function readInvestmentFile(
  bytes: Uint8Array,
  documents: readonly unknown[],
  today: IsoDate,
  newId: () => string,
): MoneyResult<InvestmentFileResult, InvestmentFileError> {
  checkArguments(bytes, documents, today, newId);
  const lines = fileRows(bytes);
  if (!lines.ok) return lines;
  const current = readInvestments(documents);
  if (!current.ok) return current;
  // `readInvestments` has accepted every one of them.
  const accepted = documents as readonly InvestmentDocument[];
  const stored = storedEntries(accepted, current.value);
  const { wrong, skipped, added } = judgeRows(lines.value, stored, today);
  if (wrong.length > 0) return { ok: false, error: { kind: "rows", rows: wrong } };
  const nextId = checkedIds(newId, stored.ids);
  const made = documentsFor(added, accepted, current.value, today, nextId);
  return { ok: true, value: { ...made, skipped } };
}
