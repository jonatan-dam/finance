# Investments: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

An overview of the funds that the user of the app holds (ADR 0023). The user enters funds, holdings from before the first entry, purchases,
sales, payouts and current values, by hand or from a file. The module checks the entries, picks the ones that count, and computes for each
fund and in total what was paid in, the value, its day, the gain or loss, and how the value is divided. It fetches no prices, gives no advice
and places no orders.

The module is pure. The stored documents, today's date and new ids are arguments. The store keeps the documents (T137), and a page in
`src/planner-web` will call the functions.

## Public API (TypeScript signatures)

All exports go through `src/investments/index.ts`.

<a id="entries"></a>

### Entries

```ts
import type { IsoDate, Money, MoneyResult } from "../core/index.js";

/** Money into the fund: "purchase". Money out of it to the user: "sale" and "payout". */
export type MovementType = "purchase" | "sale" | "payout";

/** What the user enters. `null` instead of the content withdraws what was entered for the same key. */
export type InvestmentDraft =
  | {
      readonly kind: "fund"; // key: fundId
      readonly fundId: string;
      readonly fund: { readonly name: string; readonly group: string | null } | null;
    }
  | {
      readonly kind: "opening"; // key: fundId
      readonly fundId: string;
      /** `paidIn` ≥ 0; null when the user does not know it. */
      readonly opening: { readonly day: IsoDate; readonly paidIn: Money | null } | null;
    }
  | {
      readonly kind: "movement"; // key: movementId
      readonly movementId: string;
      /** `amount` > 0 for each type. */
      readonly movement: {
        readonly fundId: string;
        readonly type: MovementType;
        readonly day: IsoDate;
        readonly amount: Money;
      } | null;
    }
  | {
      readonly kind: "value"; // key: fundId and day
      readonly fundId: string;
      readonly day: IsoDate;
      /** The value of the whole holding at the end of `day`, ≥ 0. */
      readonly value: Money | null;
    };

/** What is stored for one entry. */
export type InvestmentDocument = { readonly version: 1 } & InvestmentDraft;

/** Why an entry is refused. It holds no value that was entered. */
export type InvestmentInputError =
  | { readonly kind: "invalid-input"; readonly field: "id" | "name" | "group" | "type" | "amount" | "day" }
  | { readonly kind: "day-in-future" }
  | { readonly kind: "unknown-fund" }
  | { readonly kind: "name-taken" };

/** One purchase, sale or payout that counts. */
export type InvestmentMovement = {
  readonly movementId: string;
  readonly type: MovementType;
  readonly day: IsoDate;
  readonly amount: Money;
};

/** One fund that counts, with the entries that count for it. */
export type InvestmentFund = {
  readonly fundId: string;
  readonly name: string;
  readonly group: string | null;
  readonly opening: { readonly day: IsoDate; readonly paidIn: Money | null } | null;
  readonly movements: readonly InvestmentMovement[]; // by day, then in the order in which their ids were first added
  readonly values: readonly { readonly day: IsoDate; readonly value: Money }[]; // by day, one per day
};

/** The funds that count, in the order in which their ids were first added. */
export type Investments = { readonly funds: readonly InvestmentFund[] };

/** Check one entry and make the document to store. `today` is the current day in the user's time zone. */
export function createInvestmentDocument(
  draft: InvestmentDraft,
  current: Investments,
  today: IsoDate,
): MoneyResult<InvestmentDocument, InvestmentInputError>;

/** Check the stored documents, in the order in which they were added, and return what counts. */
export function readInvestments(
  documents: readonly unknown[],
): MoneyResult<Investments, { readonly kind: "stored-invalid" }>;
```

#### What an entry is

| Kind | Meaning |
|---|---|
| `fund` | A fund with its name and, if the user wants one, a group. A group is a text of the user; funds with the same text are one group |
| `opening` | A holding from before the first entry: what was paid in for the holding as it was at the end of `day`. One per fund |
| `movement` `purchase` | Money that the user put into the fund |
| `movement` `sale` | Money that the user got for units that were sold |
| `movement` `payout` | Money that the fund paid out to the user, and that did not stay in the fund |
| `value` | The value of the whole holding at the end of `day`, as a provider shows it. 0 means that nothing is left |

- **Amounts** are never negative. The kind says which way the money went.
- **Fees**: a purchase is what the user paid, with its fee. A sale is what the user received, after its fee. A fee that the provider takes out
  of the holding is no entry: the next value is lower. A fee that is paid apart from the holding is entered as a purchase: money went in, and
  the value did not rise.
- **A payout that stays in the fund** (new units instead of money) is no entry either: the value shows it.
- **A fund that was sold in full** has a sale and a value of 0 on the same day. The app does not guess this from the amounts, so the page
  must make it easy to enter both.
- **The day** of a movement is the day from which the provider shows it in the holding. A value holds the movements of its own day.
- **Units** are not kept, and neither is a price per unit. Nothing here is computed from them. A later version of the document can add them.
- **Ids** have no meaning. The caller makes each one at random, for example with a UUID, so that an id tells nothing about the fund wherever
  it stands. An id matches `^[a-z0-9][a-z0-9-]{0,63}$`.
- A form gets the id of a new movement when it is shown. When the same form is sent twice, the second document has the same id and changes nothing.

#### Text rule

A name or a group is first put in Unicode form NFC, and then white space at both ends is removed (`trim`). The result has 1 to 100 UTF-16 code
units and none of these: a control character (U+0000 to U+001F, U+007F to U+009F), a surrogate without its other half, U+200B, U+200E,
U+200F, U+2028 to U+202E, U+2066 to U+2069, U+FEFF. The document holds the result. Two names are the same when these results are equal; capital
and small letters differ.

#### Entry rules (`createInvestmentDocument`)

Checked in this order; the first failure is returned. "With content" means that `fund`, `opening` or `movement` is not null.

| Order | Applies to | Rule | Failure |
|---|---|---|---|
| 1 | every draft | `fundId` or `movementId`, and the `fundId` in a movement with content, matches the form of an id | `invalid-input` `id` |
| 2 | `fund` with content | `name` meets the text rule | `invalid-input` `name` |
| 3 | `fund` with content | `group` is null or meets the text rule | `invalid-input` `group` |
| 4 | `movement` with content | `type` is one of the three | `invalid-input` `type` |
| 5 | `movement` with content | `amount` is a Money (core `isMoney`) from 1 to `MAX_AMOUNT_ORE` | `invalid-input` `amount` |
| 5 | `opening` with content, `value` | the amount is null, or a Money from 0 to `MAX_AMOUNT_ORE` | `invalid-input` `amount` |
| 6 | `opening` and `movement` with content, `value` | `day` is a valid calendar date `YYYY-MM-DD` | `invalid-input` `day` |
| 7 | as 6 | `day` is not after `today` | `day-in-future` |
| 8 | every draft with a `fundId`, also the one in a movement, but not a `fund` with content | the fund is in `current` | `unknown-fund` |
| 9 | `fund` with content | no fund in `current` with another id has the same name | `name-taken` |

- `today` itself is allowed, and so is every earlier day. There is no lower limit. The caller passes the calendar day in `sync.timezone`.
- `current` is what `readInvestments` gave for the stored documents. For several entries in one step the caller reads again after each one,
  with the new document at the end of the list.
- To withdraw a movement, an opening or a value that is not there is allowed and changes nothing.
- An amount above the limit is far more likely a typing error than an amount.
- On success the value is a new object with exactly the keys that the type names, also inside `fund`, `opening` and `movement`. Other keys of
  the draft are left out.
- `current` can be older than the store, when two pages save at the same time. Two funds can then get the same name. That is no error when the
  documents are read; the user renames one.

#### Stored documents (`readInvestments`)

What the module needs from the store (T137): **one series** of documents for all funds; a call that returns all of them in the order in
which they were added; and a call that adds one or more after all others, all of them or none, in the order given. The store does not look
inside a document, and has no call that deletes or replaces one. When a document is missing or cannot be opened, the store gives an
error and no list. The order decides which entry counts, and not a time in the document, because a clock can be set back.

A document is valid when all of this holds:
- It is an object (not null, not an array) with exactly the keys that `InvestmentDocument` names for its `kind`. The same holds for `fund`, `opening`
  and `movement` when they are not null. `version` is 1, and `kind` is one of the four.
- Rules 1 to 6 of the table hold. Names and groups are not changed: one must already be free of white space at both ends. Its Unicode form is
  not checked.
- Each `fundId`, other than that of a `fund` with content, was in a `fund` with content earlier in the list. That fund may be withdrawn since.

One document that is not valid gives `stored-invalid` for the whole call, also when a later one would count instead. Nothing is skipped or
repaired, and the error carries nothing but its kind. No clock is read, so a day in the future is no error here.

**Which one counts**: for each key, the document that was added last. If it has null instead of content, nothing counts for that key. The older
ones stay in the store and have no effect. The keys are independent: `fundId` for `fund`, `fundId` for `opening`, `movementId` for `movement`,
and `fundId` with `day` for `value`. Entries of a fund that does not count are not in the result.

| What was wrong | What is added |
|---|---|
| The amount, day, type or fund of a movement | the movement with the same `movementId` and the right content |
| A movement that never took place | the same `movementId` with null |
| The amount of a value | a value for the same fund and day |
| The day or the fund of a value | a value null for the wrong fund and day, and the value where it belongs |
| An opening | the opening again; it replaces the older one, also with another day |
| The name or the group of a fund | the fund with the same `fundId` |
| A fund that was entered by mistake | the `fundId` with null. The fund with content again brings it back with its entries |

An entry for an earlier day than the newest is put in its place by day.

**Thrown errors** are programmer errors. `TypeError`, with a message that holds no value: `today` is not a valid calendar date; `documents` is
not an array; `draft` is not an object with one of the four kinds; `fund`, `opening` or `movement` in it is neither null nor an object.

#### Limits

| Constant (exported) | Value | Meaning |
|---|---|---|
| `MAX_AMOUNT_ORE` | 100 000 000 000 | Largest amount of one entry (1 000 000 000 kroner) |
| `MAX_FILE_BYTES` | 262 144 | Largest file (§ File) |
| `MAX_FILE_ROWS` | 2 000 | Most rows in a file, without the header and the empty lines (§ File) |

They are technical limits and no facts. They belong to the app, and are no config option. A sum leaves the safe range of core only with more than 90 000 entries
of the largest amount. Core then throws its `RangeError`, which is not caught.

<a id="overview"></a>

### Overview

```ts
/** An amount, or the reason why there is none. Never 0 in place of a reason. */
export type Figure<Reason extends string> =
  | { readonly known: true; readonly amount: Money }
  | { readonly known: false; readonly reason: Reason };

/** A share of the value in whole hundredths of a per cent: 3 333 is 33.33 %. */
export type Share =
  | { readonly known: true; readonly basisPoints: number }
  | { readonly known: false; readonly reason: "no-value" | "total-zero" };

/** The newest value of a fund, and the movements after its day, which are not in it. */
export type ValueFigure =
  | {
      readonly known: true;
      readonly amount: Money;
      readonly day: IsoDate;
      readonly later: { readonly count: number; readonly paidIn: Money; readonly received: Money };
      /** True when there is a later movement, or when the opening is of a later day than the value. */
      readonly outdated: boolean;
    }
  | { readonly known: false; readonly reason: "no-value" };

export type FundOverview = {
  readonly fundId: string;
  readonly name: string;
  readonly group: string | null;
  readonly paidIn: Figure<"opening-unknown" | "not-entered">;
  readonly received: Money;
  /** Movements on or before the day of the opening. They are part of it and are not counted again. */
  readonly coveredByOpening: number;
  readonly value: ValueFigure;
  readonly gain: Figure<"no-value" | "value-before-opening" | "opening-unknown" | "not-entered">;
  readonly share: Share;
};

/** A sum over the funds that have the figure. `without` has the ids of the others; `amount` is null when no fund has it. */
export type PartialSum = { readonly amount: Money | null; readonly without: readonly string[] };

export type GroupOverview = {
  readonly group: string | null; // null: the funds without a group
  readonly fundIds: readonly string[];
  readonly value: PartialSum;
  readonly share: Share;
};

export type InvestmentOverview = {
  readonly funds: readonly FundOverview[]; // in the order of `investments.funds`
  readonly groups: readonly GroupOverview[]; // in the order of the first fund of each
  readonly total: {
    readonly paidIn: PartialSum;
    readonly received: Money;
    readonly value: PartialSum;
    readonly gain: PartialSum;
    /** First and last day of the values in the sum that are not 0; null when there is none. */
    readonly valueDays: { readonly first: IsoDate; readonly last: IsoDate } | null;
    /** The ids of the funds whose value is outdated. */
    readonly outdated: readonly string[];
  };
};

/** Compute the overview of what counts. */
export function investmentOverview(investments: Investments): InvestmentOverview;
```

`investments` is always what `readInvestments` returned.

#### One fund

1. **Counted movements.** Without an opening, all movements of the fund count. With one, only those with a day after the day of the opening. The
   others are part of what the user entered as opening. `coveredByOpening` is their number, so that the page can say so.
2. **`paidIn`** is the amount of the opening plus all counted purchases. **A sale or a payout never lowers it.** It is `opening-unknown` when the
   opening has `paidIn` null. It is `not-entered` when the fund has no opening and no purchase: nobody said what was paid in.
3. **`received`** is the sum of the counted sales and payouts; 0 when there is none.
4. **`value`** is the value with the latest day. `later` counts and adds up the counted movements after that day. A movement on the day itself is in
   the value. An older value has no effect.
5. **`gain`** is a statement about the day of the value: **value + received − paid in, each up to and including that day**. It is below 0 for
   a loss. Movements after the day are left out of it, and `outdated` says that there are some. The first of these that holds gives the reason
   instead:

   | Order | Condition | Reason |
   |---|---|---|
   | 1 | the fund has no value | `no-value` |
   | 2 | the value is of an earlier day than the opening | `value-before-opening` |
   | 3 | the opening has `paidIn` null | `opening-unknown` |
   | 4 | no opening, and no purchase up to and including the day of the value | `not-entered` |

So a known gain is `value.amount + (received − later.received) − (paidIn.amount − later.paidIn)`. The page needs this to explain the numbers
of a fund with later movements. A gain is no taxable gain and no yearly return, and the page says so.

#### Total

- `paidIn`, `value` and `gain` each add up the funds that have a known figure. `without` names the others, in the order of the funds. When no
  fund has the figure, `amount` is null and not 0, also when there are no funds at all. The page never shows such a sum without its mark.
- `received` is the sum over all funds.
- `gain` adds up the gains of the funds, each on the day of its own value. It is not computed from the other three sums: they can cover other
  funds and later movements.
- Values from different days are added. `valueDays` shows how far apart they are, and the page shows both days when they differ. A value of 0 is left
  out of `valueDays`, because a fund that was sold long ago would make every total look old.
- An outdated value is in the sum as it was entered. `outdated` names its fund.

#### How the value is divided

- The shares are of the total value, so only funds with a value have one. A fund without a value gets `no-value`. When the total is 0, the
  others get `total-zero`.
- Otherwise the shares are the core `allocateByWeights` of 10 000 hundredths of a per cent, with the values as weights, in the order of the funds. That
  is rounding by **largest remainder**: each share is rounded down, and the hundredths that are left go to the largest remainders, the
  earlier fund first when two are equal. **The shares add up to exactly 100 %**, and each is less than 0.01 percentage points from the
  exact one.
- A share can be 0 with a value above 0. The page then shows "less than 0.01 %".
- **Groups**: each text in `group` is one group, and all funds without a group are one more, with `group` null. The value of a group is a
  `PartialSum` over its funds. Its share is the sum of the known shares of its funds, so the groups add up to 100 % too. A group in which no fund
  has a value gets `no-value`; else `total-zero` when the total is 0.

**Results are computed again each time and never stored.** A correction or a late entry therefore changes them.

#### Known limits of the overview

- The app cannot see that an entry is missing, for example a purchase that the user forgot. The gain is then too high.
- When a purchase leaves the bank account some days before the provider shows it in the holding, a value from the days between does not hold it. The
  user of the app enters the day on which the provider shows it.
- For a fund with an opening, the gain is measured from the amount that the user entered there. Sales before that day are not known.
- What was paid in for units that were sold later stays in `paidIn`. The app has no cost price for the units that are left.

<a id="file"></a>

### File

```ts
export type InvestmentRowRule =
  | "columns" | "quote" | "fund" | "kind" | "day" | "day-in-future" | "amount"
  | "ambiguous-fund" | "repeated" | "differs-from-stored";

/** Why a file is refused. It names rows by their line number, the header being line 1, and holds nothing from the file. */
export type InvestmentFileError =
  | { readonly kind: "too-large" | "encoding" | "header" | "no-rows" | "too-many-rows" | "stored-invalid" }
  | { readonly kind: "rows"; readonly rows: readonly { readonly row: number; readonly rule: InvestmentRowRule }[] };

export type InvestmentFileResult = {
  /** The documents to add in one step, in this order; `[]` when the store already has every row. */
  readonly documents: readonly InvestmentDocument[];
  /** Names of the funds that the file adds, in the order of their first row. */
  readonly newFunds: readonly string[];
  /** Rows that add nothing. "stored": the entry counts already. "corrected": it was stored, and was changed or withdrawn since. */
  readonly skipped: readonly { readonly row: number; readonly reason: "stored" | "corrected" }[];
};

/** Check a whole file against the stored documents, and make the documents to add. `newId` gives a new random id at each call. */
export function readInvestmentFile(
  bytes: Uint8Array,
  documents: readonly unknown[],
  today: IsoDate,
  newId: () => string,
): MoneyResult<InvestmentFileResult, InvestmentFileError>;
```

This is a format of the app's own, which the user fills in, for example in a spreadsheet. It is not the format of a bank or broker.

```text
fund;kind;day;amount
Example fund A;opening;2029-12-31;10000
Example fund A;purchase;2030-01-10;500
Example fund A;value;2030-01-31;11000,50
Example fund B;opening;2029-12-31;
Example fund B;payout;2030-04-10;30.00
```

#### Form

- UTF-8 text, with or without a byte order mark. A line ends with LF or CRLF; the last one needs no end.
- Line 1 is the header, exactly `fund;kind;day;amount`. Every other line is a row with these four fields, with `;` between them. White space
  at both ends of a field is removed, also in the header.
- A line with nothing but white space and `;` is empty. It is skipped, but keeps its line number.
- There are no quotes: a `"` anywhere in a row is an error, and so is a `;` too many. A fund with one of them in its name cannot be in a file; the user of the app renames it.
- **fund**: the name, by the text rule. A fund that counts and has the same name is meant. A name that no such fund has makes a new fund without a group.
- **kind**: `opening`, `purchase`, `sale`, `payout` or `value`, in small letters.
- **day**: `YYYY-MM-DD` only.
- **amount**: kroner, `^[0-9]{1,12}([.,][0-9]{1,2})?$`. A comma and a point both mean decimals, and there is no sign, currency or thousands separator.
  So `1.000` is refused and not read as 1 or 1000. The limits are those of § Entries. The amount may be empty for an `opening` only: unknown.
- A file cannot withdraw or correct an entry, and cannot name a group. That is done on the page.

#### Checks

The file is accepted as a whole or not at all. The first of these that fails is returned:

| Order | Rule | Error |
|---|---|---|
| 1 | at most `MAX_FILE_BYTES` bytes | `too-large` |
| 2 | valid UTF-8 | `encoding` |
| 3 | line 1 is the header; an empty file has none | `header` |
| 4 | at least one row that is not empty | `no-rows` |
| 5 | at most `MAX_FILE_ROWS` such rows | `too-many-rows` |
| 6 | `readInvestments(documents)` is `ok` | `stored-invalid` |
| 7 | every row meets every rule below | `rows`, with each wrong row once, by line number |

For one row, the first rule that fails is reported:

| Order | `rule` | The row is wrong when |
|---|---|---|
| 1 | `columns` | it does not have exactly four fields |
| 2 | `quote` | it has a `"` |
| 3 | `fund` | the name breaks the text rule |
| 4 | `kind` | the kind is not one of the five |
| 5 | `day` | the day is not a valid calendar date `YYYY-MM-DD` |
| 6 | `day-in-future` | the day is after `today` |
| 7 | `amount` | the amount does not have the form, is empty where it may not be, or is outside the limits of § Entries |
| 8 | `ambiguous-fund` | two or more funds that count have the name |
| 9 | `repeated` | it is a `value`, and an earlier row that meets rules 1 to 8 is a `value` for the same fund and day; or both are an `opening` of the same fund. Also when the amounts are equal |
| 10 | `differs-from-stored` | see below |

#### Entries that are already stored

A file can be given twice, and can hold entries that were entered by hand. So the rows are compared with all stored
documents: a content **was held before** when a document has it that no longer counts, because it was corrected or withdrawn.

- **`value`** (content: fund, day, amount) and **`opening`** (content: fund, day, amount or unknown):
  1. The entry that counts for the key has the same content: skipped, `stored`.
  2. Otherwise, the content was held before: skipped, `corrected`. The file does not bring back what the user has put right.
  3. Otherwise, another entry counts for the key: the row is wrong, `differs-from-stored`. The user of the app decides which one is right, and
     changes the file or the entry.
  4. Otherwise it is new.
- **`purchase`, `sale`, `payout`** (content: fund, type, day, amount): two equal ones on a day can both be right, so they are counted. Let `c` be the number of
  movements that count and have the content, and `h` the number of other `movementId`s with a document that has it. Of the rows with this content, in the order of the
  file, the first `c` are skipped as `stored`, the next `h` as `corrected`, and the rest are new.

A second equal purchase that the user really made is therefore added only when the file has a row for each, or by hand. The page shows the skipped rows, so that the user can see this.

#### Result

- `documents` has first the new funds, in the order of their first row, and then the new entries, in the order of the rows. Each has the form of § Entries.
- `newId` is called once for each new fund and then once for each new movement, in the order of `documents`. It is not called when the file is refused.
- The function stores nothing. The caller shows `newFunds`, the number of new entries and `skipped`, and adds the documents in one step after the user
  agrees. A misspelt or an old name appears as a new fund there. The caller calls the function again with the documents stored at that time when it saves.

**Thrown errors**: `TypeError`, with a message that holds no value: `bytes` is not a `Uint8Array`; `documents` or `today` as in § Entries; `newId` gives something
that is not an id, or one that a stored document or this result already has.

## Acceptance criteria

T136 writes no code. T138 meets the first block, and a later task the second one.

### Entries and overview (T138)

- [ ] IV1 Exports and imports: `src/investments/index.ts` exports the functions `createInvestmentDocument`, `readInvestments` and `investmentOverview`, the constant
      `MAX_AMOUNT_ORE`, and the types of § Entries and § Overview, with exactly those signatures, and nothing else. The module imports `src/core/index.ts` only: no
      Node built-in, no `Date`, no `Math.random`, no floating point on money.
- [ ] IV2 New entry: IN1 to IN8 give the stated documents, each with exactly the keys of its type.
- [ ] IV3 Refusals: IN9 to IN20 give the stated error, in the order of the table. An error has no key but `kind` and `field`.
- [ ] IV4 Which entry counts: IR1 to IR9 give the stated funds, openings, movements and values, in the stated order.
- [ ] IV5 Stored documents that are not valid: each case of IR10 gives exactly `{ kind: "stored-invalid" }`, also when a later document has the same key and is valid.
- [ ] IV6 One fund, with purchases, sales, payouts and later movements: IO1 to IO7 give the stated figures.
- [ ] IV7 One fund, with an opening: IO8 to IO12 give the stated figures, `coveredByOpening` included.
- [ ] IV8 One fund, with something missing: IO13 to IO16 give the stated reasons, and no 0 in place of one.
- [ ] IV9 Total: IT1 to IT5 give the stated sums, `without`, `valueDays` and `outdated`.
- [ ] IV10 Shares and groups: IT1 to IT6 give the stated shares, which add up to 10 000 for the funds and for the groups whenever the total value is above 0.
- [ ] IV11 Wrong arguments: each case of "Thrown errors" of § Entries throws a `TypeError` with a message that holds none of the values. No function changes an argument, and all
      accept frozen ones.
- [ ] IV12 Property tests (fast-check) check every invariant of the first block below, over lists of 0 to 40 documents for 1 to 5 funds, with corrections and withdrawals.

### File (a later task)

- [ ] IF1 Exports: `readInvestmentFile`, `MAX_FILE_BYTES`, `MAX_FILE_ROWS` and the types of § File are added to the exports of IV1, and nothing else. The import rules of IV1 hold.
- [ ] IF2 The example: FF1 gives the stated documents in the stated order, the two new funds and no skipped row. `newId` was called 4 times.
- [ ] IF3 Form: FF2 gives the result of FF1 for each of its variants.
- [ ] IF4 Files that are refused as a whole: FF3 to FF8 give the stated error, in the order of the table. A file of exactly `MAX_FILE_BYTES` bytes and one with exactly
      `MAX_FILE_ROWS` rows are accepted.
- [ ] IF5 One wrong row: each row of FF9 gives the stated rule with its line number.
- [ ] IF6 Several wrong rows: FF10 gives each wrong row once, by line number. Right rows in the same file add nothing, and `newId` is not called.
- [ ] IF7 The same file twice: FF11 gives no documents, no new funds, and every row as `stored`.
- [ ] IF8 Equal movements: FF12 to FF14 give the stated numbers of new and skipped rows.
- [ ] IF9 Corrected and withdrawn entries: FF15 to FF17 are skipped as `corrected`.
- [ ] IF10 Values and openings that differ from the stored ones: FF18 gives `differs-from-stored`.
- [ ] IF11 No leak: for every file of the examples, an error holds only `kind`, `rows`, `row` and `rule`. Each case of "Thrown errors" of § File throws a `TypeError` with a message
      that holds none of the values. No argument is changed.
- [ ] IF12 Property tests (fast-check) check every invariant of the second block below, over files of 1 to 40 rows for 1 to 5 funds.

## Invariants

Entries and overview (T138), for every list of documents that `readInvestments` accepts:
- A document that `createInvestmentDocument` gives for the result of a list can be added to the end of that list, and the longer list is accepted. This also holds after `JSON.stringify`
  and `JSON.parse`, and when other accepted documents were added in between.
- Adding an `opening`, a `movement` or a `value` changes nothing of any other key. Adding a `fund` changes only that fund, and whether its entries count. The same document added twice in a row
  gives the same result as once.
- Changing the order of documents with different keys, while those of each key keep theirs and each fund stays before its entries, changes nothing in the result
  of `readInvestments` but the order of the funds and of movements of one day.
- Funds have unique ids, values of one fund have days that rise strictly, and movements are ordered by day.
- For each fund with a known gain: `gain.amount = value.amount + (received − later.received) − (paidIn.amount − later.paidIn)`, exactly.
- A sale or payout added to a fund never changes `paidIn`. A movement after the day of the value never changes `gain`.
- Each fund is in a `PartialSum` or in its `without`, and never in both. `amount` is null exactly when no fund is in the sum, and else it is exactly the sum of the figures of those funds.
- When the total value is above 0, the known shares of the funds add up to 10 000, and so do those of the groups. Each is a whole number from 0 to 10 000, and less than 1 from
  `10 000 × value ÷ total`. The values of the groups add up to the total value.
- Pure and deterministic: no clock, no I/O, and no argument is mutated.

File, for every file and every list of documents that `readInvestments` accepts:
- The result is `ok` with documents, or an error without any. It is never a part of the file.
- After an `ok` result, the stored documents with the new ones at their end are accepted by `readInvestments`. The same file against that list gives no documents and no new funds.
- Everything that counted before still counts afterwards, unchanged. A file only adds funds, openings, movements and values.
- The number of rows that are not empty is the number of skipped rows plus the number of documents that are not a `fund`.
- Within the limits, an empty line, white space around a field, CRLF instead of LF, or a byte order mark changes nothing but the line numbers.
- Pure: the result depends on the arguments and on what `newId` gives only, and no argument is mutated.

## Synthetic examples

All funds, amounts and days are invented. Amounts are in øre, but in a file in kroner. `A`, `B` and `C` are the ids `fund-a`, `fund-b` and `fund-c`, with the names "Example fund A" and so on.
`today` is 2030-06-30.

### New entries

`current` has A with the group "Stocks", and B without a group.

| # | Draft | Expected |
|---|---|---|
| IN1 | fund C, name `"  Example fund C "`, group null | the document with `version` 1 and the name `"Example fund C"` |
| IN2 | fund A, name "Example fund D", group "Bonds" | the document: A gets another name and group |
| IN3 | fund A, name "Example fund A", group null | the document: its own name is not taken |
| IN4 | opening of A, 2029-12-31, 500 000; the same with `paidIn` 0; the same with null | each: the document |
| IN5 | movement `m1`: purchase, A, 2030-06-30 (today), 50 000 | the document |
| IN6 | value of A, 2030-06-30: 0; and 100 000 000 000 | each: the document |
| IN7 | null for fund A, for the opening of A, for movement `m9`, which is not there, and for the value of A on 2030-01-31 | each: the document with null |
| IN8 | IN5 with an extra key `note` in the draft and in `movement` | the document of IN5, without `note` |
| IN9 | fund with `fundId` `"Fund A"`, `""` or 65 letters `a`; IN5 with `fundId` `"Fund A"` in `movement`; null for the movement `"M1"` | each: `invalid-input` `id` |
| IN10 | fund C with the name `""`, `"   "`, 101 letters `a`, `"a\nb"`, or `"a\u202Eb"` | each: `invalid-input` `name` |
| IN11 | fund C with the group `""` or `undefined` (cast) | each: `invalid-input` `group` |
| IN12 | IN5 with the type `"fee"` (cast) | `invalid-input` `type` |
| IN13 | IN5 with the amount 0, −1, 0.5 (cast), `"50000"` (cast) or 100 000 000 001 | each: `invalid-input` `amount` |
| IN14 | value of A on 2030-01-31: −1, −0 (cast), `undefined` (cast) or 100 000 000 001; opening of A with `paidIn` −1 | each: `invalid-input` `amount` |
| IN15 | IN5 with the day `"2030-02-30"`, `"2030-1-31"` or `""` | each: `invalid-input` `day` |
| IN16 | IN5 on 2030-07-01; an opening of A on 2030-07-01; the value of A on 2030-07-01 as null | each: `day-in-future` |
| IN17 | the opening, a movement and a value of C, each with right content; null for fund C | each: `unknown-fund` |
| IN18 | fund C with the name "Example fund B"; fund A with the name `" Example fund B"` | each: `name-taken` |
| IN19 | IN5 with the amount 0 and the day `"2030-02-30"` | `invalid-input` `amount` |
| IN20 | the value of C on 2030-07-01: 100 000 | `day-in-future` |

### Stored documents

Documents in the order in which they were added. `fund A` is A with its name and no group. `m1: purchase A 01-10 100 000` is a movement; days without a year are in 2030.

| # | Documents | Expected |
|---|---|---|
| IR1 | none | no funds |
| IR2 | fund B; fund A; value A 02-28: 120 000; value A 01-31: 110 000 | B without entries, then A with the values of 01-31 and 02-28 |
| IR3 | fund A; value A 01-31: 11 000; value A 01-31: 110 000 | A with one value, 110 000 |
| IR4 | fund A; value A 01-31: 110 000; value A 01-31: null; value A 02-28: 120 000 | A with the value of 02-28 only |
| IR5 | fund A; m2: purchase A 03-10 40 000; m1: purchase A 01-10 100 000; m3: purchase A 01-10 100 000; m2: purchase A 03-10 50 000 | A with m1, m3, and m2 with 50 000 |
| IR6 | fund A; fund B; m1: purchase A 01-10 100 000; m1: purchase B 01-10 100 000; m2: sale A 02-10 5 000; m2: null | A without movements, B with m1 |
| IR7 | fund A; opening A 2029-12-31 500 000; opening A 2029-11-30 null | A with the opening of 2029-11-30, unknown |
| IR8 | fund A; m1: purchase A 01-10 100 000; fund A null; value A 01-31: 110 000 | no funds |
| IR9 | IR8, then fund A with the name "Example fund D"; fund B; fund B with the name "Example fund D" | A with m1 and the value of 01-31, then B; both have the name "Example fund D" |
| IR10 | `fund A`, then one of these, then a valid document, with the same key where there is one. Not an object: null, `[]`, `"x"`. Or a valid document with one change: `version` 2; no `version`; the kind `"note"`; an extra key; an extra key in `movement`; a key missing in `opening`; the name `" Example fund A"`; the day `"2030-02-30"`; a movement of 0; a value of −1; an amount above `MAX_AMOUNT_ORE`; the `fundId` of a fund that is not in the list, or is only later in it | each: `stored-invalid` |

### One fund

"Later" is `count` / `paidIn` / `received`. "Out" is `outdated`. Without a mention `coveredByOpening` is 0. A day without a year is in 2030.

| # | Entries | Paid in | Received | Value | Later | Out | Gain |
|---|---|---|---|---|---|---|---|
| IO1 | purchase 01-10 100 000; value 01-31 90 000; value 02-28 110 000 | 100 000 | 0 | 110 000 on 02-28 | 0 / 0 / 0 | no | 10 000 |
| IO2 | purchase 01-10 100 000; sale 03-10 40 000; value 03-31 50 000 | 100 000 | 40 000 | 50 000 on 03-31 | 0 / 0 / 0 | no | −10 000 |
| IO3 | purchase 01-10 100 000; value 01-31 110 000; purchase 02-10 50 000 | 150 000 | 0 | 110 000 on 01-31 | 1 / 50 000 / 0 | yes | 10 000 |
| IO4 | purchase 01-31 100 000; value 01-31 100 000 | 100 000 | 0 | 100 000 on 01-31 | 0 / 0 / 0 | no | 0 |
| IO5 | purchase 01-10 100 000; payout 04-10 3 000; value 04-30 101 000 | 100 000 | 3 000 | 101 000 on 04-30 | 0 / 0 / 0 | no | 4 000 |
| IO6 | purchase 01-10 100 000; value 04-30 110 000; sale 05-10 120 000; value 05-10 0 | 100 000 | 120 000 | 0 on 05-10 | 0 / 0 / 0 | no | 20 000 |
| IO7 | IO6 without the value of 05-10 | 100 000 | 120 000 | 110 000 on 04-30 | 1 / 0 / 120 000 | yes | 10 000 |
| IO8 | opening 2029-12-31 500 000; purchase 01-10 100 000; value 02-28 650 000 | 600 000 | 0 | 650 000 on 02-28 | 0 / 0 / 0 | no | 50 000 |
| IO9 | opening 2029-12-31 500 000; purchase 2029-12-31 100 000; sale 2029-06-01 5 000; value 2029-12-31 520 000 (`coveredByOpening` 2) | 500 000 | 0 | 520 000 on 2029-12-31 | 0 / 0 / 0 | no | 20 000 |
| IO10 | opening 2029-12-31 null; purchase 01-10 100 000; value 02-28 650 000 | `opening-unknown` | 0 | 650 000 on 02-28 | 0 / 0 / 0 | no | `opening-unknown` |
| IO11 | opening 2029-12-31 500 000; value 2029-12-01 480 000 | 500 000 | 0 | 480 000 on 2029-12-01 | 0 / 0 / 0 | yes | `value-before-opening` |
| IO12 | opening 2029-12-31 0; value 01-31 20 000 | 0 | 0 | 20 000 on 01-31 | 0 / 0 / 0 | no | 20 000 |
| IO13 | purchase 01-10 100 000 | 100 000 | 0 | `no-value` | none | none | `no-value` |
| IO14 | value 01-31 650 000 | `not-entered` | 0 | 650 000 on 01-31 | 0 / 0 / 0 | no | `not-entered` |
| IO15 | value 01-31 650 000; purchase 02-10 100 000 | 100 000 | 0 | 650 000 on 01-31 | 1 / 100 000 / 0 | yes | `not-entered` |
| IO16 | no entries | `not-entered` | 0 | `no-value` | none | none | `no-value` |

### Total, shares and groups

| # | Funds | Paid in | Received | Value | Gain | `valueDays` | `outdated` | Shares of the funds | Groups: value, share |
|---|---|---|---|---|---|---|---|---|---|
| IT1 | A as IO8 and B as IO3, both in "Stocks"; C as IO13, without a group | 850 000 | 0 | 760 000 without C | 60 000 without C | 2030-01-31 to 2030-02-28 | B | 8 553; 1 447; `no-value` | "Stocks": 760 000, 10 000. None: null without C, `no-value` |
| IT2 | A as IO1 and B as IO6, both without a group; C as IO10 in "Bonds" | 200 000 without C | 120 000 | 760 000 | 30 000 without C | 2030-02-28 to 2030-02-28 | none | 1 447; 0; 8 553 | None: 110 000, 1 447. "Bonds": 650 000, 8 553 |
| IT3 | A as IO6 | 100 000 | 120 000 | 0 | 20 000 | null | none | `total-zero` | None: 0, `total-zero` |
| IT4 | A as IO13 | 100 000 | 0 | null without A | null without A | null | none | `no-value` | None: null without A, `no-value` |
| IT5 | no funds | null | 0 | null | null | null | none | no funds | no groups |
| IT6 | A, B and C, each as IO4, in "Stocks", "Bonds" and "Stocks" | 300 000 | 0 | 300 000 | 0 | 2030-01-31 to 2030-01-31 | none | 3 334; 3 333; 3 333 | "Stocks": 200 000, 6 667. "Bonds": 100 000, 3 333 |

In IT1 the exact shares are 8 552.63 and 1 447.37: rounded down they add up to 9 999, and the last hundredth goes to A. In IT5 every `without` is `[]`.

### Files

`newId` gives `id-1`, `id-2` and so on. "The example" is the file in § File; its rows are lines 2 to 6. Without a mention there are no stored documents.

| # | File and stored documents | Expected |
|---|---|---|
| FF1 | the example | 7 documents: fund `id-1` "Example fund A" and fund `id-2` "Example fund B", each without a group; opening of `id-1`, 2029-12-31, 1 000 000; movement `id-3`, purchase, `id-1`, 2030-01-10, 50 000; value of `id-1`, 2030-01-31: 1 100 050; opening of `id-2`, 2029-12-31, null; movement `id-4`, payout, `id-2`, 2030-04-10, 3 000 |
| FF2 | the example with CRLF; with a byte order mark; without an end at the last line; with spaces around each field; with `;;;` and an empty line at the end | each: the documents of FF1 |
| FF3 | `MAX_FILE_BYTES` + 1 bytes that are not valid UTF-8 | `too-large` |
| FF4 | the example with the single byte E6 in a name | `encoding` |
| FF5 | an empty file; the example without line 1; with the header `fund,kind,day,amount`; with `Fund;Kind;Day;Amount` | each: `header` |
| FF6 | the header alone; the header and `;;;` | each: `no-rows` |
| FF7 | the header and `MAX_FILE_ROWS` + 1 rows | `too-many-rows` |
| FF8 | the example, with a stored document `{}` | `stored-invalid` |
| FF9 | the header and one of the rows in the table below | `rows`, with row 2 and the stated rule |
| FF10 | the header; a right row; a row with the kind `fee`; an empty line; a row with the day `2030-02-30` and the amount `x` | `rows`: row 3 `kind`, row 5 `day` |
| FF11 | the example, with the documents of FF1 stored | no documents, no new funds, rows 2 to 6 `stored` |
| FF12 | twice the row `Example fund A;purchase;2030-01-10;500`, with fund A stored and no movement | two new movements |
| FF13 | the file of FF12, with one such purchase entered by hand | row 2 `stored`, row 3 new |
| FF14 | one such row, with two such purchases stored | row 2 `stored`, no documents |
| FF15 | one such row, with that purchase stored and then corrected to 60 000 | row 2 `corrected`, no documents |
| FF16 | two such rows, with `m1` as such a purchase that counts and `m2` as one that was withdrawn | row 2 `stored`, row 3 `corrected` |
| FF17 | `Example fund A;value;2030-01-31;1100`, with that value stored, and after it 120 000 for the same day, or null | each: row 2 `corrected`, no documents |
| FF18 | `Example fund A;value;2030-01-31;1100`, with 120 000 stored for that day; `Example fund A;opening;2029-12-31;5000`, with an opening of 2029-11-30 and 500 000 stored | each: `rows`, row 2 `differs-from-stored` |

One wrong row (FF9). A fund A is stored; for the last but one, two funds are stored that both have the name "Example fund B".

| Row | Rule |
|---|---|
| `Example fund A;purchase;2030-01-10`; the same with `;500;x` at the end | `columns` |
| `"Example fund A";purchase;2030-01-10;500` | `quote` |
| `;purchase;2030-01-10;500`; a name of 101 letters | `fund` |
| `Example fund A;Purchase;2030-01-10;500`; the kind `fee`; an empty kind | `kind` |
| `Example fund A;purchase;10.01.2030;500`; the day `2030-02-30` | `day` |
| `Example fund A;purchase;2030-07-01;500` | `day-in-future` |
| `Example fund A;purchase;2030-01-10;` followed by nothing, `0`, `-500`, `1 000`, `1.000`, `1.000,00`, `5,`, `500 kr` or `1000000000,01` | `amount` |
| `Example fund A;value;2030-01-31;` | `amount` |
| `Example fund B;purchase;2030-01-10;500` | `ambiguous-fund` |
| `Example fund A;value;2030-01-31;1100` in line 2 and again in line 3; the rule is then for row 3 | `repeated` |

## Config options

None. The funds are private and are kept in the store, not in the config. The limits are constants (§ Limits). The page uses `sync.timezone`, which exists.

## Out of scope

Later pieces, in the order in which they must be built:
- Follow-up task: Store: keep the investment entries (T137).
- Follow-up task: Investments: check the entries and compute the overview (T138, IV1 to IV12).
- Follow-up task: Investments: read a file with entries (IF1 to IF12).
- Follow-up task: Planner web: page for the investment overview (spec). It settles the routes, forms and texts, among them the way to enter a sale in full with its value of 0, the marks for
  `without`, `outdated` and `coveredByOpening`, and the sentence that a gain is no taxable gain and the page is no advice. It adds `src/investments` to the
  imports that the SPEC, the `CLAUDE.md` and an approved test of `src/planner-web` allow.
- Follow-up task: Planner web: the page for the investment overview.
- Follow-up task: Planner web: bring in a file with investment entries. It settles how the file reaches the server, because a request body may have 65 536 bytes today, and shows the result
  before anything is saved.
- Follow-up task: Runbook: enter investments by hand and from a file.

Not planned:
- Prices or names from outside, statements of a bank or broker, and any new host or port. Each needs a decision of its own (ADR 0023).
- Advice, a target for how the value is divided, and orders.
- Tax on a gain, tax accounts and deductions.
- Shares, currencies other than NOK, units, prices per unit, a cost price for the units that are left, a yearly return and charts over time.
- Recognising purchases in the bank's records, and writing to Actual Budget.
- Deleting or rewriting a stored entry, writing a file, and correcting entries or naming groups in a file.

## Open questions

None of them blocks a task.
- Which day a provider shows for a purchase: that of the order, of the trade or of the settlement [?]. The user of the app takes the day from which the holding includes it.
- Whether the amount that a provider shows as paid in is lowered by earlier sales [?]. The opening takes the amount as entered, and the gain is then measured from it.
- Whether spreadsheets keep a day in the form `YYYY-MM-DD` when they write a file with `;` [U]. If not, the row is refused with `day`, and nothing is read wrongly. The runbook must say how to set the column.
- Whether 2 000 rows are enough for one file [U]. If not, several files can be used, one after the other.
