// T186 import command, SB1 route: problems of one SB1 bank (src/import-command/SPEC.md § One SB1 bank, steps 1 to 4;
// criteria IB4 to IB7). `command` checks after each run that the stored access changes only with a request for the bank.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { SB1_UNSTABLE_FIELDS } from "../adapters/sb1/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CREDENTIALS_C,
  credentialsText,
  damage,
  profileIn,
  putSecret,
  withBankC,
  withoutBankB,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccessDoc,
  docA,
  NEEDED_KEYS,
  READER_NEEDED_KEYS,
  sb1FactId,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  CALLS,
  done,
  type Edit,
  fetchOf,
  importLine,
  isSb1Request,
  N1,
  type Ran,
  rows,
  saveConsent,
  skipped,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bankOf,
  type FactsOver,
  forgetLine,
  giveLine,
  importedOf,
  ingestOf,
  leaveResponse,
  overlapLine,
  PROBLEMS,
  reconfigure,
  removeSecret,
  run,
  SB1_CALLS,
  sb1Facts,
  sb1World,
  type Sb1World,
  withoutSb1Settings,
  withSb1Bank,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";

afterEach(removeTempDirs);

const N1_CALLS = [...CALLS, ...CALLS];
const INVALID_DOC = { ...docA(), extra: 1 };
const MISSING = "bank-a: the credentials cannot be used: missing";
const STORED_INVALID = "bank-a: the stored consent cannot be read: stored-invalid";
const PARAMETER: FactsOver = { login: { "api.bank_parameter": "bankid" } };

/** The bank has these lines only, its accounts are `bank-problem`, and the aggregator bank is imported as usual. */
async function expectProblem(
  w: Sb1World,
  lines: readonly string[],
  after: readonly string[] = [],
): Promise<Ran> {
  const before = rows(w.setup).bank_consents;
  const ran = await run(w);
  expect(ran).toMatchObject({
    code: 2,
    out: [...PROBLEMS, ...N1],
    err: [...lines, ...N1_CALLS, ...after],
  });
  expect(ran.requests.filter(isSb1Request)).toEqual([]);
  expect(rows(w.setup).bank_consents).toEqual(before);
  return ran;
}

/** A second SB1 bank with one account, whose stored access uses the tokens of the fake bank. */
const withBankD = withSb1Bank("bank-d", ["acc-006"]);
async function putAccessD(w: Sb1World): Promise<void> {
  const links = [{ accountId: "acc-006", accountKey: "K-1", matchKey: null }];
  const document: AccessDoc = docA({ id: "d".repeat(32), links });
  await saveConsent(w.setup, "bank-d", document);
}
const bankKeyOf =
  (id: string, key: string): Edit =>
  (doc) => {
    bankOf(doc, id).bank_key = key;
  };

describe("IB4 problems of step 2", () => {
  it("without adapters.sb1", async () => {
    const w = await sb1World({ config: [withoutSb1Settings] });
    await expectProblem(w, ["bank-a: adapters.sb1 is not set"]);
  });

  /** A text of the wrong form for each needed fact. */
  const WRONG = {
    "api.authorize_url": "http://login.example/authorize",
    "api.token_url": "login.example/token",
    "api.client_authentication": "cookie",
    "api.login_scope": "a  b",
    "api.bank_parameter": "a b",
    "api.grant_refused_codes": "invalid_grant invalid_grant",
    access_token_lifetime: "0",
    refresh_token_lifetime: "0",
    "api.base_url": "http://api.example",
    "api.accept_header": "æ",
    "api.accounts_request": "https://api.example/syn/accounts",
    "api.transactions_request": "/syn/transactions?account={account}&from={from}",
    "api.row_limit": "0",
  } as const;
  // Eight of the login and five of the reader; the type check refuses a key without an entry in `WRONG`.
  it.each([...NEEDED_KEYS, ...READER_NEEDED_KEYS])(
    "the fact %s unknown, missing, and of a wrong form",
    async (key) => {
      const cases = [
        ["unknown", "unknown"],
        [null, "unknown"],
        [WRONG[key], "invalid"],
      ] as const;
      for (const [value, shown] of cases) {
        const change = { [key]: value };
        const isLogin = (NEEDED_KEYS as readonly string[]).includes(key);
        const w = await sb1World({ facts: isLogin ? { login: change } : { reader: change } });
        await expectProblem(w, [`bank-a: fact ${sb1FactId(key)}: ${shown}`]);
      }
    },
  );

  it("without the bank_key that the facts ask for; an SB1 bank that has one is imported", async () => {
    const w = await sb1World({
      config: [withBankD, bankKeyOf("bank-d", "bank-x")],
      facts: PARAMETER,
    });
    await putAccessD(w);
    putSecret(w.setup, "bank-d", "synthetic-client\nSECRET-SYNTH");
    const before = rows(w.setup).bank_consents;
    const ran = await run(w);
    expect(ran).toMatchObject({
      code: 2,
      out: [done("acc-006", 1), ...PROBLEMS, ...N1],
      err: ["bank-a: bank_key is not set", ...SB1_CALLS.slice(0, 3), ...N1_CALLS],
    });
    const kept = before.filter((row) => !row.includes("bank-d"));
    expect(kept).toHaveLength(2);
    expect(rows(w.setup).bank_consents).toEqual(expect.arrayContaining(kept));
  });

  it("a missing secret and an invalid stored document beside it give no line", async () => {
    const w = await sb1World({ config: [withoutSb1Settings], document: INVALID_DOC });
    removeSecret(w);
    await expectProblem(w, ["bank-a: adapters.sb1 is not set"]);
  });

  it("with two causes only the first is told: the settings, the facts of the login, bank_key, the facts of the reader", async () => {
    const reader = { "api.row_limit": "unknown" } as const;
    const scope = { "api.login_scope": "unknown" } as const;
    const noSettings = await sb1World({ config: [withoutSb1Settings], facts: { login: scope } });
    await expectProblem(noSettings, ["bank-a: adapters.sb1 is not set"]);
    const login = await sb1World({ facts: { login: { ...PARAMETER.login, ...scope }, reader } });
    await expectProblem(login, [`bank-a: fact ${sb1FactId("api.login_scope")}: unknown`]);
    const bankKey = await sb1World({ facts: { ...PARAMETER, reader } });
    await expectProblem(bankKey, ["bank-a: bank_key is not set"]);
  });
});

describe("IB5 problems of steps 3 and 4", () => {
  it("a missing secret", async () => {
    const w = await sb1World();
    removeSecret(w);
    await expectProblem(w, [MISSING]);
  });

  it("a secret that createClient refuses", async () => {
    const w = await sb1World();
    putSecret(w.setup, "bank-a", "only one line");
    await expectProblem(w, ["bank-a: the credentials cannot be used: invalid-credentials"]);
  });

  it("a stored document that is not valid", async () => {
    await expectProblem(
      await sb1World({ document: INVALID_DOC }),
      [STORED_INVALID],
      [forgetLine()],
    );
  });

  it("a stored document that the store cannot open: storage, and no line about a new login", async () => {
    const w = await sb1World();
    damage(w.setup, "bank-a");
    await expectProblem(w, ["bank-a: the stored consent cannot be read: storage"]);
  });

  it("a wrong secret and a document that is not valid: both lines, the secret first", async () => {
    const w = await sb1World({ document: INVALID_DOC });
    putSecret(w.setup, "bank-a", "only one line");
    await expectProblem(
      w,
      ["bank-a: the credentials cannot be used: invalid-credentials", STORED_INVALID],
      [forgetLine()],
    );
  });

  it("a missing secret and no login yet: only the line about the secret", async () => {
    const w = await sb1World({ document: null });
    removeSecret(w);
    await expectProblem(w, [MISSING]);
  });

  it("two SB1 banks with the same missing secret each have their line, in config order", async () => {
    const sameSecret: Edit = (doc) => {
      bankOf(doc, "bank-d").credentials_ref = "secret:bank-a";
    };
    const w = await sb1World({ config: [withBankD, sameSecret] });
    await putAccessD(w);
    removeSecret(w);
    const ran = await run(w);
    expect(ran).toMatchObject({
      code: 2,
      out: [skipped("acc-006", "bank-problem"), ...PROBLEMS, ...N1],
      err: [MISSING.replace("bank-a", "bank-d"), MISSING, ...N1_CALLS],
    });
    expect(ran.requests.filter(isSb1Request)).toEqual([]);
  });
});

describe("IB6 left out", () => {
  const profileOf =
    (over: JsonObject): Edit =>
    (doc) => {
      (doc.profiles as JsonObject)["profile-a"] = {
        consent_days: 20,
        dedup_fields: ["transaction_date", "amount"],
        pending_has_stable_id: false,
        amount_sign: "debit_negative",
        booking_date_field: "transaction_date",
        ...over,
      };
      bankOf(doc, "bank-a").profile = "profile-a";
    };
  const UNKNOWN_FIELD = profileOf({ dedup_fields: ["entry_reference"] });
  const UNSTABLE_FIELD = profileOf({ dedup_fields: [String(SB1_UNSTABLE_FIELDS[0])] });
  const SHORT = ingestOf({ pending_match_window_days: 11 });

  it.each([
    ["an unknown field", UNKNOWN_FIELD, "bank-a: unknown-field"],
    ["an unstable field", UNSTABLE_FIELD, "bank-a: unstable-field"],
    ["an overlap below the window of the config", SHORT, overlapLine(11)],
    [
      "an overlap below the window of the profile",
      profileOf({ pending_match: { window_days: 13 } }),
      overlapLine(13),
    ],
  ])(
    "%s gives its one line, also with an unknown fact and a missing secret beside it",
    async (_name, edit, line) => {
      const w = await sb1World({ config: [edit] });
      const before = rows(w.setup).bank_consents;
      const expected = { code: 2, out: [...N1, ...PROBLEMS], err: [line, ...N1_CALLS] };
      expect(await run(w)).toMatchObject(expected);
      expect(rows(w.setup).bank_consents).toEqual(before);

      const more = await sb1World({
        config: [edit],
        facts: { login: { "api.login_scope": "unknown", refresh_token_lifetime: null } },
        document: INVALID_DOC,
      });
      removeSecret(more);
      expect(await run(more)).toMatchObject(expected);
    },
  );

  it("a bank with a good profile of its own is imported", async () => {
    const w = await sb1World({ config: [profileOf({})] });
    expect(await run(w)).toMatchObject({
      code: 0,
      out: [done("acc-001", 1), done("acc-002"), ...N1],
    });
  });

  it("with the overlap equal to the needed days the bank is imported, and with one day less it is not", async () => {
    const window = ingestOf({ pending_match_window_days: 12 });
    const equal = await sb1World({ config: [window, fetchOf({ overlap_days: 12 })] });
    expect(await run(equal)).toMatchObject({ code: 0, err: [...SB1_CALLS, ...N1_CALLS] });
    const less = await sb1World({ config: [window, fetchOf({ overlap_days: 11 })] });
    expect(await run(less)).toMatchObject({ code: 2, err: [overlapLine(12), ...N1_CALLS] });
  });

  it("the accounts come after the lines of the run, in config order together with those of an aggregator bank that was left out", async () => {
    const wrongB: Edit = (doc) => {
      const profiles = doc.profiles as JsonObject;
      profiles["profile-ok"] = structuredClone(profileIn(doc));
      bankOf(doc, "bank-c").profile = "profile-ok";
      profileIn(doc).dedup_fields = ["no_such_field"];
    };
    const w = await sb1World({
      config: [withBankC("after"), wrongB, SHORT],
      consents: ["bank-b", "bank-c"],
    });
    putSecret(w.setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [
        done("acc-005"),
        ...PROBLEMS,
        skipped("acc-003", "bank-problem"),
        skipped("acc-004", "bank-problem"),
      ],
      err: [overlapLine(11), "bank-b: unknown-field", ...CALLS],
    });
  });
});

describe("IB7 a response left from an earlier run", () => {
  /** Only the SB1 bank, so that every changed row is one of its accounts. */
  async function withLeftover(document?: object | null, ...config: readonly Edit[]) {
    const w = await sb1World({
      config: [withoutBankB, ...config],
      consents: [],
      ...(document === undefined ? {} : { document }),
    });
    await leaveResponse(w);
    return w;
  }
  const leftoverLines = (reason: string) => [
    `acc-001: skipped, ${reason}; leftover: ${importLine(1)}`,
    skipped("acc-002", reason),
  ];
  async function expectImported(
    w: Sb1World,
    reason: string,
    err: readonly string[],
    now = at("06:05"),
  ): Promise<void> {
    const before = rows(w.setup).bank_consents;
    expect(await run(w, now)).toMatchObject({
      code: 2,
      out: leftoverLines(reason),
      err,
      requests: [],
    });
    expect((await importedOf(w, "acc-001")).records.map(({ amount }) => amount)).toEqual([-4500]);
    expect(rows(w.setup).bank_consents).toEqual(before);
  }

  it.each(["api.login_scope", "refresh_token_lifetime"] as const)(
    "is imported after a problem of step 2: %s is unknown",
    async (key) => {
      const w = await withLeftover();
      sb1Facts(w.setup, { login: { [key]: "unknown" } });
      await expectImported(w, "bank-problem", [`bank-a: fact ${sb1FactId(key)}: unknown`]);
    },
  );

  it("is imported after a problem of step 3 and of step 4", async () => {
    const secret = await withLeftover();
    removeSecret(secret);
    await expectImported(secret, "bank-problem", [MISSING]);
    const document = await withLeftover(INVALID_DOC);
    await expectImported(document, "bank-problem", [STORED_INVALID, forgetLine()]);
  });

  it("is imported without a stored access, and with one that has ended", async () => {
    await expectImported(await withLeftover(null), "no-consent", [giveLine()]);
    // `A` ends on 2026-03-21.
    const ended = at("06:05", "2026-03-22");
    await expectImported(await withLeftover(), "consent-expired", [giveLine()], ended);
  });

  it("stays unchanged after a problem of step 1, and the first command after the repair imports it", async () => {
    const w = await withLeftover();
    const before = rows(w.setup);
    reconfigure(w, withoutBankB, ingestOf({ pending_match_window_days: 12 }));
    expect(await run(w)).toMatchObject({ code: 2, out: PROBLEMS, err: [overlapLine(12)] });
    expect(rows(w.setup)).toEqual(before);

    reconfigure(w, withoutBankB);
    const repaired = await run(w);
    expect(repaired).toMatchObject({ code: 0, err: SB1_CALLS });
    expect(repaired.out[0]).toContain(`; leftover: ${importLine(1)}; import: `);
    expect((await importedOf(w, "acc-001")).records).toHaveLength(1);
  });
});
