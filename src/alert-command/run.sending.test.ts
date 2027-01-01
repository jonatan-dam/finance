// T192 alert command: the list of sent keys, the clock, sending and saving (src/alert-command/SPEC.md § Order of a
// command, § What still counts, § Sending and saving; criteria AC7 to AC10).
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AlertMachine,
  alertMachine,
  command,
  damageList,
  E,
  E_DUE,
  LINE,
  listOf,
  MAIL,
  MAIL_FAILURES,
  NO_LIST,
  noBanks,
  NOISE,
  NOW,
  OUT,
  PASSWORD,
  rejecting,
  replaced,
  runWith,
  S,
  saveListAsOther,
  TO,
  type WithOver,
} from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { messageOf, TEXT } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { contents } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestOf } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failedWith, RANDOM } from "../../tests/helpers/mail.js";
import type { MailResult } from "../alerts/index.js";

afterEach(removeTempDirs);

/** An alert is due and the condition of `S` is over, so a command would both send and save. */
const DUE = { ...E_DUE, list: [S] } satisfies AlertMachine;
const NO_CALLS = { now: 0, connect: 0, randomBytes: 0 };

// ---- AC7 ----

describe("AC7 the list of sent keys cannot be read", () => {
  const ENDED = { code: 2, out: [], err: [LINE.list] };

  it("a damaged row: only its line, 2, no clock and no connection, and the row stays as it is", async () => {
    const setup = await alertMachine(DUE);
    damageList(setup);
    const before = contents(setup);
    const { ran, calls } = await command(setup);
    expect(ran).toEqual(ENDED);
    expect(calls).toEqual(NO_CALLS);
    expect(contents(setup)).toEqual(before);
  });

  it.each([
    ["storage", () => Promise.resolve({ ok: false, error: { kind: "storage" } } as const)],
    ["a call that rejects", rejecting],
  ])("%s: no consent, import or balance is read, and nothing is sent or saved", async (_n, get) => {
    const setup = await alertMachine(DUE);
    const { ran, order, calls } = await runWith(setup, {
      store: (real) => ({ ...real, sentAlerts: replaced(real.sentAlerts, { get }) }),
    });
    expect(ran).toEqual(ENDED);
    expect(order).toEqual(["sentAlerts.get"]);
    expect(calls).toEqual(NO_CALLS);
    expect(await listOf(setup)).toEqual({ revision: 1, keys: [S] });
  });
});

// ---- AC8 ----

describe("AC8 the clock is wrong", () => {
  const CLOCKS: readonly (readonly [string, () => Date])[] = [
    [
      "now throws",
      () => {
        throw new Error(NOISE);
      },
    ],
    ["an invalid Date", () => new Date(Number.NaN)],
    // In Europe/Oslo this is the first minute of the year 10000.
    ["a day after the year 9999", () => new Date("9999-12-31T23:00:00.000Z")],
  ];
  const TAX_DUE = interestOf(10_000_000, 15_000_000);
  const MACHINES: readonly (readonly [string, AlertMachine])[] = [
    ["with a bank and accounts", DUE],
    ["without a bank", { accounts: [], edits: [noBanks, TAX_DUE], list: [S] }],
    ["without an account", { ...DUE, accounts: [] }],
  ];

  it.each(
    MACHINES.flatMap(([m, machine]) => CLOCKS.map(([c, now]) => [c, m, now, machine] as const)),
  )(
    "%s, %s: 1 and its message, nothing is sent and no row changes",
    async (_clock, _machine, now, machine) => {
      const setup = await alertMachine(machine);
      const before = contents(setup);
      const { ran, calls } = await command(setup, { now });
      expect(ran).toEqual({ code: 1, out: [], err: [LINE.clock] });
      expect(calls).toEqual({ now: 1, connect: 0, randomBytes: 0 });
      expect(contents(setup)).toEqual(before);
    },
  );

  it("the last time of the year 9999 is not wrong", async () => {
    const setup = await alertMachine();
    const { ran } = await command(setup, { now: () => new Date("9999-12-31T22:59:59.999Z") });
    expect(ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
  });

  it("the message is the last line, after those of the parts that cannot be read", async () => {
    const setup = await alertMachine({ consents: { "bank-a": "invalid" } });
    const { ran } = await command(setup, { now: () => new Date(Number.NaN) });
    expect(ran.code).toBe(1);
    expect(ran.err).toEqual([LINE.consent("bank-a", "stored-invalid"), LINE.clock]);
  });

  it("now is called once in every command that reaches step 11", async () => {
    for (const machine of [{}, DUE, { accounts: [], edits: [noBanks] }]) {
      const { ran, calls } = await command(await alertMachine(machine));
      expect(ran.code).toBe(0);
      expect(calls.now).toBe(1);
    }
  });
});

// ---- AC9 ----

const rejects = (): Promise<never> => Promise.reject(new Error(NOISE));
const throws = (): never => {
  throw new Error(NOISE);
};
/** Everything by which a message is not sent, and the reason in the line. */
const NOT_SENT: readonly (readonly [string, () => Promise<MailResult>])[] = [
  ...MAIL_FAILURES.map(
    (reason) => [reason, () => Promise.resolve(failedWith(reason))] as [string, typeof rejects],
  ),
  ["unexpected", rejects],
  ["unexpected", throws],
];
const named = NOT_SENT.map(([reason, send], i) => {
  const how = i === NOT_SENT.length - 1 ? " (throws)" : reason === "unexpected" ? " (rejects)" : "";
  return [`${reason}${how}`, LINE.notSent(reason as "unexpected"), send] as const;
});

describe("AC9 sending", () => {
  it("send is called once, with the message, the settings, the password, the Date of now, and connect and randomBytes of io", async () => {
    const setup = await alertMachine(E_DUE);
    const now = new Date(NOW);
    const run = await runWith(setup, { now: () => now });
    expect(run.ran).toEqual({ code: 0, out: [OUT.sent], err: [] });
    expect(run.sent).toHaveLength(1);
    const [[mail, mailIo] = []] = run.sent;
    if (mail === undefined || mailIo === undefined) throw new Error("send was not called");
    expect(mail.message).toEqual(messageOf(TEXT.ending(14)));
    expect(mail.server).toMatchObject(MAIL);
    expect({ to: mail.to, password: mail.password }).toEqual({ to: TO, password: PASSWORD });
    expect(mail.now).toBe(now);

    // Only now, because the function itself must call neither of them.
    expect(run.calls).toMatchObject({ connect: 0, randomBytes: 0 });
    const options = { host: "other.example.com" };
    mailIo.connect(options).destroy();
    expect(run.connectOptions).toEqual([options]);
    expect(run.calls.connect).toBe(1);
    expect(mailIo.randomBytes(16)).toEqual(RANDOM);
    expect(run.calls.randomBytes).toBe(1);
  });

  it("through the command: the server of the config gets the login, the addresses and the time", async () => {
    const setup = await alertMachine(E_DUE);
    const { mails, connectOptions } = await command(setup);
    expect(connectOptions).toEqual([
      expect.objectContaining({ host: MAIL.host, port: MAIL.port }) as unknown,
    ]);
    expect(mails).toEqual([
      {
        ...messageOf(TEXT.ending(14)),
        from: `<${MAIL.from}>`,
        to: `<${TO}>`,
        date: "Tue, 03 Mar 2026 11:00:00 +0000",
        login: true,
      },
    ]);
  });

  it("without a message neither send nor connect is called", async () => {
    const setup = await alertMachine();
    expect((await runWith(setup)).sent).toEqual([]);
    const { ran, calls } = await command(setup);
    expect(ran).toEqual({ code: 0, out: [OUT.none], err: [] });
    expect(calls).toEqual({ now: 1, connect: 0, randomBytes: 0 });
  });

  it.each(named)("%s: its line, not sent and 2, and no second call", async (_name, line, send) => {
    const setup = await alertMachine(E_DUE);
    const { ran, sent } = await runWith(setup, { send });
    expect(ran).toEqual({ code: 2, out: [OUT.notSent], err: [line] });
    expect(sent).toHaveLength(1);
  });
});

// ---- AC10 ----

describe("AC10 what is saved", () => {
  const OTHER = "other:x";

  it("after sent: keysIfSent, with one save at the revision that was read", async () => {
    const setup = await alertMachine({ ...E_DUE, list: [S, OTHER] });
    const { saved } = await runWith(setup);
    expect(saved).toEqual([[1, [E, OTHER]]]);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [E, OTHER] });
  });

  it.each(named)("after %s: keysIfNotSent, also when a condition is over", async (_n, _l, send) => {
    const setup = await alertMachine({ ...E_DUE, list: [S, OTHER] });
    const { saved } = await runWith(setup, { send });
    expect(saved).toEqual([[1, [OTHER]]]);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [OTHER] });
  });

  it("without a message: keysIfNotSent when a condition is over", async () => {
    const setup = await alertMachine({ list: [S, OTHER] });
    const { ran, saved } = await runWith(setup);
    expect(ran).toEqual({ code: 0, out: [OUT.none], err: [] });
    expect(saved).toEqual([[1, [OTHER]]]);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [OTHER] });
  });

  it.each<[string, AlertMachine, WithOver, number]>([
    ["without a message", { list: [OTHER] }, {}, 1],
    ["without a message and without a list", {}, {}, 0],
    ["after a message that was not sent", { ...E_DUE, list: [OTHER] }, { send: rejects }, 1],
  ])("the same keys, %s: save is not called and the revision stays", async (_n, m, over, rev) => {
    const setup = await alertMachine(m);
    const { saved } = await runWith(setup, over);
    expect(saved).toEqual([]);
    expect(await listOf(setup)).toEqual({ revision: rev, keys: m.list ?? NO_LIST.keys });
  });

  it("another list saved during the sending: revision-conflict, sent and 2, and that list stays", async () => {
    const setup = await alertMachine(DUE);
    const { ran, mails } = await command(setup, {
      onConnect: () => {
        saveListAsOther(setup, 2);
      },
    });
    expect(ran).toEqual({ code: 2, out: [OUT.sent], err: [LINE.notSaved("revision-conflict")] });
    expect(mails).toHaveLength(1);
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [OTHER] });
  });

  it("another list saved in now, without a message: revision-conflict, none new and 2, and that list stays", async () => {
    const setup = await alertMachine({ list: [S] });
    const { ran } = await command(setup, {
      now: () => {
        saveListAsOther(setup, 2);
        return new Date(NOW);
      },
    });
    expect(ran).toEqual({ code: 2, out: [OUT.none], err: [LINE.notSaved("revision-conflict")] });
    expect(await listOf(setup)).toEqual({ revision: 2, keys: [OTHER] });
  });

  const MESSAGES: readonly (readonly [
    string,
    AlertMachine,
    WithOver,
    string,
    readonly string[],
  ])[] = [
    ["sent", DUE, {}, OUT.sent, []],
    ["not sent", DUE, { send: rejects }, OUT.notSent, [LINE.notSent("unexpected")]],
    ["no message", { list: [S] }, {}, OUT.none, []],
  ];
  const SAVES = [
    ["storage", () => Promise.resolve({ ok: false, error: { kind: "storage" } } as const)],
    ["another error", () => Promise.resolve({ ok: false, error: { kind: "not-found" } } as const)],
    ["a call that rejects", rejecting],
  ] as const;
  it.each(MESSAGES.flatMap((m) => SAVES.map(([name, save]) => [m[0], name, m, save] as const)))(
    "%s, and save gives %s: storage and 2, one save, and the row stays",
    async (_message, _save, [, machine, over, out, err], save) => {
      const setup = await alertMachine(machine);
      const { ran, saved } = await runWith(setup, {
        ...over,
        store: (real) => ({ ...real, sentAlerts: replaced(real.sentAlerts, { save }) }),
      });
      expect(ran).toEqual({ code: 2, out: [out], err: [...err, LINE.notSaved("storage")] });
      expect(saved).toHaveLength(1);
      expect(await listOf(setup)).toEqual({ revision: 1, keys: [S] });
    },
  );
});
