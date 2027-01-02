// T218 planner-web: property tests for every invariant marked T217 (src/planner-web/SPEC.md § Invariants; criterion W171), over
// lists of 0 to 40 documents for 1 to 5 funds, with corrections and withdrawals, also of funds. Each property counts the kinds
// of case it met, and requires at least one of each. Every fund, name, day and amount is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, parsePage } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { keyOf, listArb, unordered, withoutKey } from "../../tests/helpers/investment-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { stored, TODAY } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACTIONS,
  CORRECTION_MESSAGES,
  type EntryPath,
  openForm,
  pathOf,
  sendForm,
} from "../../tests/helpers/planner-web-corrections.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { trimmed } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { header, post, signedIn } from "../../tests/helpers/planner-web.js";
import { ore } from "../core/index.js";
import {
  type InvestmentDocument,
  type Investments,
  readInvestments,
} from "../investments/index.js";

const SEED = 218;
const TIME_LIMIT = 120_000;
const EARLIEST = "1900-01-01";

/** What counts of these documents; throws when `readInvestments` refuses them. */
function countedOf(documents: readonly unknown[]): Investments {
  const read = readInvestments(documents);
  if (!read.ok) throw new Error("the stored list is not valid");
  return read.value;
}

/** An entry that counts, with its day. */
type Counted = { readonly entry: EntryPath; readonly day: string };
const entriesOf = ({ funds }: Investments): Counted[] =>
  funds.flatMap(({ fundId, opening, movements, values }) => [
    ...(opening === null ? [] : [{ entry: [fundId, "opening"] as const, day: opening.day }]),
    ...movements.map(({ movementId, day }) => ({
      entry: [fundId, `movements/${movementId}`] as const,
      day,
    })),
    ...values.map(({ day }) => ({ entry: [fundId, `values/${day}`] as const, day })),
  ]);

/** The key that a path names, as `keyOf` writes it. */
function keyOfPath([fundId, entry]: EntryPath): string {
  const [kind, rest = ""] = entry.split("/");
  if (kind === "opening") return `opening ${fundId}`;
  return kind === "movements" ? `movement ${rest}` : `value ${fundId} ${rest}`;
}

const isNull = (document: InvestmentDocument | undefined): boolean => {
  if (document?.kind === "opening") return document.opening === null;
  if (document?.kind === "movement") return document.movement === null;
  return document?.kind === "value" && document.value === null;
};
const newestOf = (documents: readonly InvestmentDocument[], key: string) =>
  documents.findLast((document) => keyOf(document) === key);

// Few days and amounts, so that the same key and the same content come back.
const dayArb = fc.oneof(
  { weight: 9, arbitrary: fc.constantFrom("2029-12-31", "2030-01-31", "2030-02-28", "2030-06-30") },
  { weight: 1, arbitrary: fc.constantFrom("2030-07-01", "zq-day", "1899-12-31", "") },
);
const amountArb = fc.oneof(
  { weight: 9, arbitrary: fc.constantFrom("0", "1", "900", "1 000 000 000") },
  { weight: 1, arbitrary: fc.constantFrom("zq-amount", "1.000", "", "1000000000,01") },
);
/** What is typed; a field that is left out is sent as it was filled in. */
const typedArb = (fundIds: readonly string[]) =>
  fc.record(
    {
      fund: fc.oneof(
        { weight: 9, arbitrary: fc.constantFrom(...fundIds) },
        { weight: 1, arbitrary: fc.constantFrom("zq-fund", "fund-d", "") },
      ),
      type: fc.oneof(
        { weight: 9, arbitrary: fc.constantFrom("purchase", "sale", "payout") },
        { weight: 1, arbitrary: fc.constantFrom("zq-type", "") },
      ),
      day: dayArb,
      amount: amountArb,
    },
    { requiredKeys: [] },
  );
const postArb = (fundIds: readonly string[]) =>
  fc.record({
    action: fc.constantFrom(...ACTIONS),
    /** Which entry: mostly one that counts, else any stored key at any fund. */
    counts: fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, fc.constant(false)),
    pick: fc.nat(1000),
    fundId: fc.constantFrom(...fundIds),
    /** How many documents were added after the form was opened; below 0: the revision is ahead of the store. */
    behind: fc.oneof({ weight: 6, arbitrary: fc.constant(0) }, fc.integer({ min: -1, max: 5 })),
    typed: typedArb(fundIds),
  });
type Post = {
  readonly counts: boolean;
  readonly pick: number;
  readonly fundId: string;
};

/** The entry that a post is about. */
function entryFor(documents: readonly InvestmentDocument[], { counts, pick, fundId }: Post) {
  const counted = entriesOf(countedOf(documents)).map(({ entry }) => entry);
  const keys = documents.flatMap((document): EntryPath[] => {
    if (document.kind === "movement") return [[fundId, `movements/${document.movementId}`]];
    if (document.kind === "value") return [[fundId, `values/${document.day}`]];
    return [[fundId, "opening"]];
  });
  const from = counts && counted.length > 0 ? counted : keys;
  return from[pick % Math.max(1, from.length)] ?? ([fundId, "movements/none"] as const);
}

/** The fields of a post whose form was not opened first. */
const fieldsOf = (revision: number, typed: object) => ({
  fund: "fund-a",
  type: "purchase",
  day: "2030-01-31",
  amount: "900",
  ...typed,
  revision: String(Math.max(0, revision)),
});

const caseArb = listArb.chain(({ fundIds, drafts }) =>
  fc.record({
    fundIds: fc.constant(fundIds),
    documents: fc.constant(drafts.map(stored)),
    posts: fc.array(postArb(fundIds), { minLength: 1, maxLength: 5 }),
  }),
);

describe("W171 any stored list and any POST to a correction route", () => {
  it(
    "at most one add; not 303: nothing changes; 303: only added, still valid, other keys as before, null after a withdrawal, and the same form again adds nothing",
    async () => {
      const { h, s } = await signedIn();
      const met = tally(
        "correct saved",
        "withdraw saved",
        "opening saved",
        "movement saved",
        "value saved",
        "value moved",
        "correct counts already",
        "withdraw counts already",
        "404",
        "409",
        "422",
        "0 documents",
        "40 documents",
        "5 funds",
        "a withdrawn fund",
      );
      await fc.assert(
        fc.asyncProperty(caseArb, async ({ fundIds, documents, posts }) => {
          h.investments.documents = documents;
          if (documents.length === 0) met.count("0 documents");
          if (documents.length === 40) met.count("40 documents");
          if (fundIds.length === 5) met.count("5 funds");
          for (const p of posts) {
            const older = h.investments.documents as readonly InvestmentDocument[];
            const before = countedOf(older);
            const entry = entryFor(older, p);
            const path = pathOf(entry, p.action);
            const fields = fieldsOf(older.length - p.behind, p.typed);
            const from = h.investments.added.length;
            const response = await post(h, path, fields, s);
            const added = h.investments.added.slice(from);
            expect(added.length).toBeLessThanOrEqual(1);
            const now = h.investments.documents as readonly InvestmentDocument[];
            if (response.status !== 303) {
              expect(now).toEqual(older);
              expect(added).toEqual([]);
              if (response.status === 404) met.count("404");
              else if (response.status === 409) met.count("409");
              else if (response.status === 422) met.count("422");
              else throw new Error(`the status ${String(response.status)}`);
              continue;
            }
            const saved = (added[0] ?? []) as readonly InvestmentDocument[];
            expect(now).toEqual([...older, ...saved]);
            const others = (counted: Investments) =>
              unordered(saved.reduce((left, document) => withoutKey(left, document), counted));
            expect(others(countedOf(now))).toEqual(others(before));
            if (p.action === "withdraw") expect(isNull(newestOf(now, keyOfPath(entry)))).toBe(true);

            const [first] = saved;
            met.count(`${p.action} ${first === undefined ? "counts already" : "saved"}`);
            if (saved.length === 2) met.count("value moved");
            else if (first !== undefined && first.kind !== "fund") met.count(`${first.kind} saved`);
            if (older.some((d) => d.kind === "fund" && d.fund === null))
              met.count("a withdrawn fund");

            const again = await post(h, path, fields, s);
            expect(again.status).toBe(303);
            expect(header(again, "location")).toBe(header(response, "location"));
            expect(h.investments.documents).toEqual(now);
            expect(h.investments.added.length).toBe(from + added.length);
          }
        }),
        { numRuns: 400, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "no message and no log entry holds a text that was typed",
    async () => {
      const { h, s } = await signedIn();
      const met = tally("message", "day", "amount", "fund", "type");
      await fc.assert(
        fc.asyncProperty(caseArb, async ({ documents, posts }) => {
          h.investments.documents = documents;
          for (const p of posts) {
            const older = h.investments.documents as readonly InvestmentDocument[];
            const from = h.logs.length;
            const path = pathOf(entryFor(older, p), p.action);
            const { body } = await post(h, path, fieldsOf(older.length, p.typed), s);
            const messages = body === "" ? [] : elements(parsePage(body), "li").map(trimmed);
            for (const message of messages) {
              expect(CORRECTION_MESSAGES).toContain(message);
              met.count("message");
            }
            if (messages.length > 0 && p.action === "correct")
              for (const name of ["day", "amount", "fund", "type"] as const)
                if (p.typed[name]?.startsWith("zq") === true) met.count(name);
            for (const entry of h.logs.slice(from)) {
              expect(entry.route).toMatch(/^investment-entry-(?:edit|withdraw)$/);
              expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
              expect(entry.event).toBeNull();
            }
          }
        }),
        { numRuns: 300, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});

describe("W171 a form that was opened before", () => {
  const openedArb = listArb.chain(({ fundIds, drafts }) =>
    fc.record({
      documents: fc.constant(drafts.map(stored)),
      pick: fc.nat(1000),
      action: fc.constantFrom(...ACTIONS),
      typed: typedArb(fundIds),
      amount: fc.option(fc.constantFrom(0, 90_000, 100_000_000_000), { nil: null }),
      otherKey: fc.boolean(),
    }),
  );

  it(
    "nothing is added when a document with one of the form's keys was stored after the form was opened",
    async () => {
      const world = await signedIn();
      const { h } = world;
      const met = tally("303", "409", "422", "the key of the path", "the key it is moved to");
      await fc.assert(
        fc.asyncProperty(
          openedArb,
          async ({ documents, pick, action, typed, amount, otherKey }) => {
            h.investments.documents = documents;
            const entries = entriesOf(countedOf(documents));
            const counted = entries[pick % Math.max(1, entries.length)];
            if (counted === undefined) return;
            const { entry } = counted;
            const opened = await openForm(world, entry, action);
            const sent = { ...opened.fields, ...typed };
            // The newer document: for the key of the path, or for the fund and day to which a value is moved.
            const [fundId, rest] = entry;
            const toFund = sent.fund ?? fundId;
            const toDay = sent.day ?? "";
            const isMoved =
              action === "correct" &&
              rest.startsWith("values/") &&
              /^2\d{3}-/.test(toDay) &&
              documents.some((d) => d.kind === "fund" && d.fundId === toFund) &&
              `values/${toDay}` !== rest;
            const money = amount === null ? null : ore(amount);
            let newer: InvestmentDocument;
            if (isMoved && otherKey)
              newer = { version: 1, kind: "value", fundId: toFund, day: toDay, value: money };
            else if (rest.startsWith("values/"))
              newer = { version: 1, kind: "value", fundId, day: counted.day, value: money };
            else if (rest === "opening") {
              const opening = { day: counted.day, paidIn: money };
              newer = {
                version: 1,
                kind: "opening",
                fundId,
                opening: amount === 0 ? null : opening,
              };
            } else {
              const content = {
                fundId,
                type: "sale",
                day: counted.day,
                amount: money ?? ore(1),
              } as const;
              const movement = amount === 0 ? null : content;
              const movementId = rest.slice("movements/".length);
              newer = { version: 1, kind: "movement", movementId, movement };
            }
            const after = [...documents, newer];
            countedOf(after);
            h.investments.documents = after;
            const from = h.investments.calls.length;
            const { status } = await sendForm(world, opened, typed);
            expect(h.investments.calls.slice(from)).toEqual(["list"]);
            expect(h.investments.documents).toEqual(after);
            if (status === 303) met.count("303");
            else if (status === 409) met.count("409");
            else if (status === 422) met.count("422");
            else throw new Error(`the status ${String(status)}`);
            met.count(isMoved && otherKey ? "the key it is moved to" : "the key of the path");
          },
        ),
        { numRuns: 400, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "the correction of an entry that counts, with a day from 1900-01-01 up to today, sent as it was opened gives 303 and adds nothing",
    async () => {
      const world = await signedIn();
      const { h } = world;
      const met = tally("opening", "opening without an amount", "movements", "values", "today");
      await fc.assert(
        fc.asyncProperty(listArb, async ({ drafts }) => {
          const documents = drafts.map(stored);
          h.investments.documents = documents;
          for (const { entry, day } of entriesOf(countedOf(documents))) {
            if (day < EARLIEST || day > TODAY) continue;
            const opened = await openForm(world, entry);
            const from = h.investments.calls.length;
            const response = await sendForm(world, opened);
            expect(response.status, entry.join(" ")).toBe(303);
            expect(header(response, "location")).toBe(`/investments/funds/${entry[0]}`);
            expect(h.investments.calls.slice(from)).toEqual(["list"]);
            const [kind] = entry[1].split("/");
            if (kind === "opening")
              met.count(opened.fields.amount === "" ? "opening without an amount" : "opening");
            else met.count(kind === "movements" ? "movements" : "values");
            if (day === TODAY) met.count("today");
          }
        }),
        { numRuns: 150, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});
