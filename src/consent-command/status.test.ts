// T077 consent command: `status` (src/consent-command/SPEC.md § Status, § Output; acceptance criterion CC15, and
// CC21 for S1 to S3). `status` shows what is stored, sends no request, reads no `credentials_ref` and changes no
// byte of the store file. `shown` checks that for every run of this file.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNT_C,
  BANK,
  BANK_C,
  breakBankIds,
  CREDENTIALS,
  currentOf,
  damage,
  END,
  END_SHOWN,
  give,
  good,
  mayBeOpenLine,
  type Ran,
  run,
  SESSION_1,
  withBankC,
  withoutBankB,
  withoutRoute,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { allFiles } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

const LINKED = [`${BANK}: acc-003 linked`, `${BANK}: acc-004 linked`];
const NONE = [`${BANK}: no consent`, `${BANK}: acc-003 not linked`, `${BANK}: acc-004 not linked`];
const USED: StoredDoc = { ...emptyDoc(), current: currentOf() };
const APRIL = "2026-04-01T00:00:00.000Z";
const notInConfig = (bankId: string): string => `${bankId}: stored, but not in the config`;
const unreadable = (bankId: string, kind: "storage" | "stored-invalid"): string =>
  `${bankId}: the stored consent cannot be read: ${kind}`;

/** `status`, after the credentials were removed: no request, and the same bytes in the store file. */
async function shown(w: World): Promise<Ran> {
  rmSync(join(w.setup.secretsDir, CREDENTIALS), { force: true });
  const bytes = () =>
    allFiles(w.setup.dataDir).map(({ path, bytes: b }) => [path, b.toString("hex")]);
  const before = bytes();
  const ran = await run(w, ["status"]);
  expect(ran.calls).toEqual([]);
  expect(bytes()).toEqual(before);
  return ran;
}

describe("CC21 status", () => {
  it("S1: no consent, for an empty store", async () => {
    const ran = await shown(await world());
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual(NONE);
    expect(ran.err).toEqual([]);
  });

  it("S2: the consent of G1 is usable on 2026-03-02 and has expired on 2026-06-01, with exit code 0 both times", async () => {
    const w = await world({ sessions: [SESSION_1] });
    expect((await give(w, [good, "1", "1", "y"])).code).toBe(0);
    w.clock.at = "2026-03-02T10:00:00.000Z";
    const usable = await shown(w);
    expect(usable.code).toBe(0);
    expect(usable.out).toEqual([`${BANK}: usable until ${END_SHOWN}`, ...LINKED]);
    w.clock.at = "2026-06-01T10:00:00.000Z";
    const expired = await shown(w);
    expect(expired.code).toBe(0);
    expect(expired.out).toEqual([`${BANK}: expired on ${END_SHOWN}`, ...LINKED]);
    expect([...usable.err, ...expired.err]).toEqual([]);
  });

  it("S3: a consent of a bank that is not in the config", async () => {
    const ran = await shown(await world({ others: { "bank-x": docD() } }));
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([...NONE, notInConfig("bank-x")]);
    expect(ran.err).toEqual([]);
  });
});

describe("CC15 the lines of a bank", () => {
  it("usable means that now is before the end: one millisecond before it, and at it", async () => {
    const w = await world({ doc: USED });
    w.clock.at = "2026-05-30T09:59:59.999Z";
    expect((await shown(w)).out[0]).toBe(`${BANK}: usable until ${END_SHOWN}`);
    w.clock.at = END;
    expect((await shown(w)).out[0]).toBe(`${BANK}: expired on ${END_SHOWN}`);
  });

  it("an account that has no link is not linked, and a link of an account outside the config is not shown", async () => {
    const links = [
      { accountId: "acc-009", uid: "u9", matchKey: null },
      { accountId: "acc-004", uid: "u2", matchKey: null },
    ];
    const ran = await shown(await world({ doc: { ...emptyDoc(), current: currentOf(links) } }));
    expect(ran.out.slice(1)).toEqual([`${BANK}: acc-003 not linked`, `${BANK}: acc-004 linked`]);
  });

  it("sessions still to be ended, and the latest end of mayBeOpen, without the entries that end now or have ended", async () => {
    const w = await world({
      doc: {
        ...USED,
        toEnd: [
          { sessionId: "S-7", validUntil: "2026-03-01T10:00:00.000Z" },
          { sessionId: "S-8", validUntil: "2026-03-01T10:00:00.001Z" },
          { sessionId: "S-9", validUntil: APRIL },
        ],
        mayBeOpen: ["2026-03-05T00:00:00.000Z", APRIL, "2026-03-01T10:00:00.000Z"],
      },
    });
    const ran = await shown(w);
    // Sessions that are left do not change the exit code of a plain status.
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([
      `${BANK}: usable until ${END_SHOWN}`,
      ...LINKED,
      `${BANK}: sessions still to be ended: 2`,
      mayBeOpenLine("2026-04-01 02:00"),
    ]);
    w.clock.at = APRIL;
    expect((await shown(w)).out).toEqual([`${BANK}: usable until ${END_SHOWN}`, ...LINKED]);
  });

  it("the banks come in config order, each with its own accounts, and the ids outside the config last", async () => {
    const others = { "aa-bank": docD(), [BANK_C]: docD(), "bank-x": docD() };
    const ofC = [`${BANK_C}: usable until ${END_SHOWN}`, `${BANK_C}: ${ACCOUNT_C} not linked`];
    const rest = [notInConfig("aa-bank"), notInConfig("bank-x")];
    const before = await shown(await world({ config: withBankC("before"), others }));
    expect(before.out).toEqual([...ofC, ...NONE, ...rest]);
    const after = await shown(await world({ config: withBankC("after"), others }));
    expect(after.out).toEqual([...NONE, ...ofC, ...rest]);
  });
});

describe("CC15 ids that are not configured on this route", () => {
  it("one is shown unless its document is empty, also with only an expired entry, and also when it is on another route", async () => {
    const old = "2020-01-01T00:00:00.000Z";
    const ran = await shown(
      await world({
        others: {
          "bank-a": docD(),
          "bank-u": emptyDoc(),
          "bank-v": { ...emptyDoc(), mayBeOpen: [old] },
          "bank-w": { ...emptyDoc(), toEnd: [{ sessionId: "S-5", validUntil: old }] },
        },
      }),
    );
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([...NONE, ...["bank-a", "bank-v", "bank-w"].map(notInConfig)]);
  });

  it("without a bank on this route: its own line first, then the stored ids, and exit code 0", async () => {
    const none = await shown(await world({ config: withoutRoute }));
    expect(none.code).toBe(0);
    expect(none.out).toEqual(["no bank uses the aggregator"]);
    const stored = await shown(await world({ config: withoutRoute, doc: USED }));
    expect(stored.code).toBe(0);
    expect(stored.out).toEqual(["no bank uses the aggregator", notInConfig(BANK)]);
    expect([...none.err, ...stored.err]).toEqual([]);
  });

  it("another bank on this route is not shown as one that is missing", async () => {
    const config = (doc: Parameters<typeof withoutBankB>[0]): void => {
      withBankC("after")(doc);
      withoutBankB(doc);
    };
    const ran = await shown(await world({ config, doc: USED }));
    expect(ran.out).toEqual([
      `${BANK_C}: no consent`,
      `${BANK_C}: ${ACCOUNT_C} not linked`,
      notInConfig(BANK),
    ]);
  });
});

describe("CC15 a document that cannot be read", () => {
  it("of a bank on this route: only its line on stderr, exit code 2, and the other banks are shown", async () => {
    for (const kind of ["stored-invalid", "storage"] as const) {
      const w = await world({
        config: withBankC("after"),
        doc: kind === "storage" ? USED : { ...USED, extra: 1 },
        others: { "bank-x": docD() },
      });
      if (kind === "storage") damage(w.setup);
      const ran = await shown(w);
      expect(ran.code).toBe(2);
      expect(ran.err).toEqual([unreadable(BANK, kind)]);
      expect(ran.out).toEqual([
        `${BANK_C}: no consent`,
        `${BANK_C}: ${ACCOUNT_C} not linked`,
        notInConfig("bank-x"),
      ]);
    }
  });

  it("of another id: its line on stderr and on stdout, exit code 2, and the ids after it are shown", async () => {
    for (const kind of ["stored-invalid", "storage"] as const) {
      const w = await world({
        others: { "bank-x": kind === "storage" ? docD() : null, "bank-y": docD() },
      });
      if (kind === "storage") damage(w.setup, "bank-x");
      const ran = await shown(w);
      expect(ran.code).toBe(2);
      expect(ran.err).toEqual([unreadable("bank-x", kind)]);
      expect(ran.out).toEqual([...NONE, notInConfig("bank-x"), notInConfig("bank-y")]);
    }
  });

  it("bankIds() fails: store: storage after the lines of the configured banks, and exit code 2", async () => {
    const w = await world({ doc: USED, others: { "bank-x": docD() } });
    breakBankIds(w.setup);
    const ran = await shown(w);
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([`${BANK}: usable until ${END_SHOWN}`, ...LINKED]);
    expect(ran.err).toEqual(["store: storage"]);
    expect(ran.timeline.at(-1)).toBe("err store: storage");
  });
});
