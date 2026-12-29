// T155 consent command: reading the consent of an SB1 bank (src/consent-command/SPEC.md § Reading for a run and for
// the alerts; acceptance criterion SL2, the examples V1 to V6 for CC21, and CC13 and CC23 as amended). The documents
// are saved through the real store. What makes a document invalid is in sb1-document.test.ts.
import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA, END, fullAccess, ID, SB1_BANK } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { dumpStore } from "../../tests/helpers/import-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectRejects, freshStore, installGuards, okOf } from "../../tests/helpers/scenarios.js";
import type { MoneyResult } from "../core/index.js";
import type { ConsentRepository, RepositoryError } from "../store/index.js";
import { readBankConsent, readSb1Consent, type Sb1Consent } from "./index.js";

installGuards();

type Read = (
  ...args: Parameters<typeof readSb1Consent>
) => Promise<
  MoneyResult<Pick<Sb1Consent, "consent">, { readonly kind: "storage" | "stored-invalid" }>
>;
const BOTH: readonly (readonly [string, Read])[] = [
  ["readSb1Consent", readSb1Consent],
  ["readBankConsent", readBankConsent],
];

async function storeWith(document?: unknown) {
  const { path, store } = await freshStore();
  if (document !== undefined) okOf(await store.consents.save(SB1_BANK, 0, document));
  return { path, store, consents: store.consents };
}

const CONSENT = { id: ID, validUntil: new Date(END) };
const ok = (consent: typeof CONSENT | null, ...links: readonly object[]) => ({
  ok: true,
  value: { consent, links },
});
const failed = (kind: "storage" | "stored-invalid") => ({ ok: false, error: { kind } });
const ONE = { accountId: "acc-001", accountKey: "K-1" };
const TWO = { accountId: "acc-002", accountKey: "K-2" };

describe("SL2 synthetic examples V1 to V6", () => {
  for (const [name, read] of BOTH) {
    it(`V1 ${name}: nothing is stored`, async () => {
      const { consents } = await storeWith();
      expect(await read(consents, SB1_BANK, ["acc-001"])).toStrictEqual(ok(null));
    });

    it(`V5 ${name}: A with current null`, async () => {
      const { consents } = await storeWith({ ...docA(), current: null });
      expect(await read(consents, SB1_BANK, ["acc-001"])).toStrictEqual(ok(null));
    });

    it(`V6 ${name}: after close()`, async () => {
      const { store, consents } = await storeWith(docA());
      store.close();
      expect(await read(consents, SB1_BANK, ["acc-001"])).toStrictEqual(failed("storage"));
    });
  }

  it("V2 readSb1Consent: the links in the order asked for, once each, and none for an id without a link", async () => {
    const { consents } = await storeWith(docA());
    const ids = ["acc-002", "acc-009", "acc-001", "acc-002"];
    expect(await readSb1Consent(consents, SB1_BANK, ids)).toStrictEqual(ok(CONSENT, TWO, ONE));
    expect(ids).toEqual(["acc-002", "acc-009", "acc-001", "acc-002"]);
  });

  it("V3 readBankConsent: the consent, and never a link", async () => {
    const { consents } = await storeWith(docA());
    expect(await readBankConsent(consents, SB1_BANK, ["acc-001"])).toStrictEqual(ok(CONSENT));
  });

  it("V4 readSb1Consent: a document of an aggregator bank gives no consent and no links", async () => {
    const { consents } = await storeWith(docD());
    expect(await readSb1Consent(consents, SB1_BANK, ["acc-003"])).toStrictEqual(ok(null));
  });
});

describe("SL2 reading", () => {
  it("with the clock of the machine after validUntil, V2 and V3 give the same", async () => {
    const { consents } = await storeWith(docA());
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2031-01-01T00:00:00Z") });
    try {
      expect(await readSb1Consent(consents, SB1_BANK, ["acc-002", "acc-001"])).toStrictEqual(
        ok(CONSENT, TWO, ONE),
      );
      expect(await readBankConsent(consents, SB1_BANK, ["acc-001"])).toStrictEqual(ok(CONSENT));
    } finally {
      vi.useRealTimers();
    }
  });

  it("ids are only compared: other forms, keys and names of object members find no link", async () => {
    const { consents } = await storeWith(docA());
    const ids = ["", "ACC-001", "acc-00", "acc-001 ", "K-1", "constructor", "__proto__"];
    expect(await readSb1Consent(consents, SB1_BANK, ids)).toStrictEqual(ok(CONSENT));
    expect(await readSb1Consent(consents, SB1_BANK, [])).toStrictEqual(ok(CONSENT));
  });

  it("a document that readSb1Consent cannot use is still checked as a whole by the rules of its own route", async () => {
    const { consents } = await storeWith({ ...docD(), extra: true });
    expect(await readSb1Consent(consents, SB1_BANK, [])).toStrictEqual(failed("stored-invalid"));
  });

  it("no result holds a refresh token, a match key or a claim", async () => {
    const mark = "marker-SL2";
    const claim = "d".repeat(32);
    const doc = fullAccess();
    doc.current.refreshToken = `${mark}-token`;
    for (const link of doc.current.links) link.matchKey = `${mark}-match`;
    doc.refreshing = { claim, until: END };
    doc.unlinked = { refreshToken: `${mark}-unlinked`, validUntil: END };
    let results = 0;
    for (const document of [doc, { ...doc, extra: mark }]) {
      const { consents } = await storeWith(document);
      for (const [name, read] of BOTH) {
        const result = await read(consents, SB1_BANK, ["acc-001", "acc-002"]);
        expect(result.ok, name).toBe(document === doc);
        const text = inspect(result, { depth: null, showHidden: true }) + JSON.stringify(result);
        expect(text, name).not.toContain(mark);
        expect(text, name).not.toContain(claim);
        results += 1;
      }
    }
    expect(results).toBe(4);
  });

  it("no call changes a row: with a consent, without one, with an invalid document and for Bank-A", async () => {
    const { path, consents } = await storeWith(fullAccess());
    okOf(await consents.save("bank-c", 0, { route: "sb1" }));
    const before = dumpStore(path);
    for (const [name, read] of BOTH) {
      expect(okOf(await read(consents, SB1_BANK, ["acc-001"])).consent, name).toEqual(CONSENT);
      expect(okOf(await read(consents, "bank-b", [])).consent, name).toBeNull();
      expect(await read(consents, "bank-c", []), name).toStrictEqual(failed("stored-invalid"));
      await expectRejects(read(consents, "Bank-A", ["acc-001"]), RangeError);
    }
    expect(dumpStore(path)).toEqual(before);
  });
});

describe("SL2 the calls to the store", () => {
  /** A repository that notes every call; only `get` gives a result. */
  function recording(get: ConsentRepository["get"]) {
    const calls: string[] = [];
    const refuse = (name: string) => () => {
      calls.push(name);
      return Promise.reject(new Error(`${name} was called`));
    };
    const consents: ConsentRepository = {
      get(bankId) {
        calls.push(`get ${bankId}`);
        return get(bankId);
      },
      save: refuse("save"),
      bankIds: refuse("bankIds"),
    };
    return { calls, consents };
  }

  for (const [name, read] of BOTH)
    it(`${name}: Bank-A and other wrong ids reject with RangeError`, async () => {
      const { consents } = await storeWith(docA());
      for (const bankId of ["Bank-A", "", "bank a"])
        await expectRejects(read(consents, bankId, ["acc-001"]), RangeError);
    });

  it("readSb1Consent reads the document once, and gives storage for every kind of error", async () => {
    const found = recording(() =>
      Promise.resolve({ ok: true, value: { revision: 1, document: docA() } }),
    );
    expect(await readSb1Consent(found.consents, SB1_BANK, ["acc-001"])).toStrictEqual(
      ok(CONSENT, ONE),
    );
    expect(found.calls).toEqual([`get ${SB1_BANK}`]);
    const kinds: readonly RepositoryError["kind"][] = [
      "not-found",
      "already-exists",
      "revision-conflict",
      "storage",
    ];
    for (const kind of kinds) {
      const { calls, consents } = recording(() => Promise.resolve({ ok: false, error: { kind } }));
      expect(await readSb1Consent(consents, SB1_BANK, []), kind).toStrictEqual(failed("storage"));
      expect(calls).toEqual([`get ${SB1_BANK}`]);
    }
  });
});
