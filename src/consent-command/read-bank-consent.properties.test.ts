// T073 consent command: property tests of readBankConsent (src/consent-command/SPEC.md § Invariants, "Stored
// consent, options and reading (T073)"). Generated documents are saved through the real store, each as the next
// revision of one bank in one store per property. Deterministic: a fixed seed.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, leafPaths, objectPaths, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
import { readBankConsent } from "./index.js";

installGuards();

/** Property runs use a real SQLite file; they get an explicit time limit (as in T059). */
const SLOW = 120_000;
const BANK = "bank-b";

// ---- Generators: every document that the SPEC allows ----

/** Any text that is not empty; names of object members and ids of the config form occur often. */
const name = fc.oneof(
  fc.constantFrom("acc-001", "acc-002", "acc-003", "__proto__", "constructor", "toString", " "),
  fc.string({ minLength: 1 }),
  fc.string({ unit: "binary", minLength: 1 }),
);

/** Any instant that a Date can hold, its ends among them. */
const END_OF_TIME = 8_640_000_000_000_000;
const instant = fc
  .oneof(
    fc.date({ noInvalidDate: true }),
    fc.date({ min: new Date(0), max: new Date("2100-01-01T00:00:00Z"), noInvalidDate: true }),
    fc.constantFrom(new Date(-END_OF_TIME), new Date(END_OF_TIME)),
  )
  .map((date) => date.toISOString());

const names = (minLength: number, maxLength: number) =>
  fc.uniqueArray(name, { minLength, maxLength });

const links = fc.integer({ min: 1, max: 5 }).chain((count) =>
  fc
    .record({
      accountIds: names(count, count),
      uids: names(count, count),
      matchKeys: fc.array(fc.option(fc.string()), { minLength: count, maxLength: count }),
    })
    .map(({ accountIds, uids, matchKeys }) =>
      accountIds.map((accountId, i) => ({
        accountId,
        uid: uids[i] ?? "",
        matchKey: matchKeys[i] ?? null,
      })),
    ),
);

const current = fc.record({
  id: fc.stringMatching(/^[0-9a-f]{32}$/),
  validUntil: instant,
  links,
});

const validDocument: fc.Arbitrary<StoredDoc> = fc
  .record({
    // The first session id is that of `current`, when there is one; the others are in `toEnd`.
    sessionIds: names(1, 4),
    ends: fc.array(instant, { minLength: 4, maxLength: 4 }),
    current: fc.option(current, { freq: 4 }),
    mayBeOpen: fc.array(instant, { maxLength: 3 }),
    repeat: fc.boolean(),
  })
  .map(({ sessionIds, ends, current: used, mayBeOpen, repeat }) => {
    const [first = "S-1", ...others] = sessionIds;
    return {
      current: used === null ? null : { ...used, sessionId: first },
      toEnd: (used === null ? sessionIds : others).map((sessionId, i) => ({
        sessionId,
        validUntil: ends[i] ?? "",
      })),
      mayBeOpen: repeat ? [...mayBeOpen, ...mayBeOpen] : mayBeOpen,
    };
  });

/** A valid document, and ids to ask for: some of its own, others, and repeats, in any order. */
const question = validDocument.chain((document) => {
  const own = document.current?.links.map((l) => l.accountId) ?? [];
  const id = own.length === 0 ? name : fc.oneof(fc.constantFrom(...own), name);
  return fc.record({ document: fc.constant(document), accountIds: fc.array(id, { maxLength: 8 }) });
});

/** A store, and a function that saves a document as the next revision of the bank. */
async function savingStore() {
  const { path, store } = await freshStore();
  let revision = 0;
  const save = async (document: unknown) => {
    revision = okOf(await store.consents.save(BANK, revision, document));
    return revision;
  };
  return { path, consents: store.consents, save };
}

// ---- The invariants ----

describe("Invariant: the result for every valid document and every list of account ids", () => {
  it(
    "consent has the id and instant of current, and links are the stored ones asked for, each once, in the order of their first place",
    async () => {
      const seen = { noConsent: 0, link: 0, withoutLink: 0, askedTwice: 0 };
      const { consents, save } = await savingStore();
      await fc.assert(
        fc.asyncProperty(question, async ({ document, accountIds }) => {
          await save(document);
          const value = okOf(await readBankConsent(consents, BANK, accountIds));
          const used = document.current;
          if (used === null) {
            seen.noConsent += 1;
            expect(value).toStrictEqual({ consent: null, links: [] });
            return;
          }
          expect(value.consent).toStrictEqual({
            id: used.id,
            validUntil: new Date(used.validUntil),
          });
          const asked = [...new Set(accountIds)];
          const expected = asked.flatMap((accountId) =>
            used.links
              .filter((l) => l.accountId === accountId)
              .map(({ uid }) => ({ accountId, uid })),
          );
          expect(value.links).toStrictEqual(expected);
          seen.link += expected.length;
          seen.withoutLink += asked.length - expected.length;
          seen.askedTwice += accountIds.length - asked.length;
        }),
        { seed: 73_002, numRuns: 300 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});

/** A valid document with one value replaced by any JSON value, or by a text that another place holds. */
const changedDocument: fc.Arbitrary<Json> = validDocument.chain((document) => {
  const doc = document as unknown as Json;
  const paths = [...leafPaths(doc), ...objectPaths(doc)].filter((path) => path !== "");
  return fc
    .record({
      path: fc.constantFrom(...paths, "toEnd", "mayBeOpen"),
      value: fc.oneof(fc.jsonValue({ maxDepth: 2 }), name, instant),
    })
    .map(({ path, value }) => setAt(structuredClone(doc), path, value as Json));
});

describe("Invariant: every JSON value saved as a document gives a value or stored-invalid, never a rejection", () => {
  const ids = fc.array(name, { maxLength: 4 });

  it(
    "for any JSON value, which gives stored-invalid as it never has the form",
    async () => {
      const { consents, save } = await savingStore();
      await fc.assert(
        fc.asyncProperty(fc.jsonValue({ maxDepth: 3 }), ids, async (document, accountIds) => {
          await save(document);
          expect(await readBankConsent(consents, BANK, accountIds)).toStrictEqual({
            ok: false,
            error: { kind: "stored-invalid" },
          });
        }),
        { seed: 73_003, numRuns: 200 },
      );
    },
    SLOW,
  );

  it(
    "for a valid document with one value changed",
    async () => {
      const seen = { valid: 0, invalid: 0 };
      const { consents, save } = await savingStore();
      await fc.assert(
        fc.asyncProperty(changedDocument, ids, async (document, accountIds) => {
          await save(document);
          const result = await readBankConsent(consents, BANK, accountIds);
          if (result.ok) {
            seen.valid += 1;
            expect(Object.keys(result.value).sort()).toEqual(["consent", "links"]);
          } else {
            seen.invalid += 1;
            expect(result.error).toStrictEqual({ kind: "stored-invalid" });
          }
        }),
        { seed: 73_004, numRuns: 400 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});

describe("Invariant: the stored revision and document are the same before and after every call", () => {
  it(
    "for valid documents, changed ones and any JSON value",
    async () => {
      const seen = { valid: 0, invalid: 0 };
      const { path, consents, save } = await savingStore();
      const saved = fc.oneof(validDocument, changedDocument, fc.jsonValue({ maxDepth: 2 }));
      await fc.assert(
        fc.asyncProperty(saved, fc.array(name, { maxLength: 4 }), async (document, accountIds) => {
          const revision = await save(document);
          const rows = dumpStore(path);
          const result = await readBankConsent(consents, BANK, accountIds);
          seen[result.ok ? "valid" : "invalid"] += 1;
          expect(dumpStore(path)).toEqual(rows);
          expect(await consents.get(BANK)).toStrictEqual({
            ok: true,
            value: { revision, document: JSON.parse(JSON.stringify(document)) as unknown },
          });
        }),
        { seed: 73_005, numRuns: 150 },
      );
      for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
    },
    SLOW,
  );
});
