// T098 alerts: planAlerts and the texts of a message (src/alerts/SPEC.md § Texts, § New alerts and the message;
// acceptance criteria AL8 to AL10 and the examples P1 to P8 of AL12). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALERT,
  at,
  CODES,
  compared,
  consent,
  failed,
  failedKey,
  gap,
  keysOf,
  messageOf,
  PLAN_EXAMPLES,
  REASONS,
  RULES,
  TEXT,
  unknown,
} from "../../tests/helpers/alerts.js";
import type { Alert, AlertConditions } from "./index.js";
import { balanceAlerts, consentAlerts, planAlerts } from "./index.js";

const E14 = ALERT.ending(14, "c1");
const E3 = ALERT.ending(3, "c1");
const G1 = ALERT.gap("2026-03-03", "acc-001");
const G2 = ALERT.gap("2026-03-06", "acc-001");
const F = ALERT.failed("acc-001");

const found = (due: readonly Alert[], over: readonly string[] = []): AlertConditions => ({
  due,
  over,
});

describe("AL12 the plan examples of the SPEC", () => {
  it("the fixture holds P1 to P8", () => {
    expect(PLAN_EXAMPLES.map(({ name }) => name.split(" ")[0])).toEqual(
      Array.from({ length: 8 }, (_, i) => `P${String(i + 1)}`),
    );
    for (const { found: all, sentKeys, expected } of PLAN_EXAMPLES)
      expect(planAlerts(all, sentKeys)).toStrictEqual(expected);
  });

  it.each(PLAN_EXAMPLES)("$name", ({ found: all, sentKeys, expected }) => {
    expect(planAlerts(all, sentKeys)).toStrictEqual(expected);
  });
});

describe("AL8 the texts and the subject are those of the SPEC", () => {
  const end = consent("c1", "2026-03-15T22:30:00.000Z");
  const lastDay = at("2026-03-15T12:00:00.000Z");
  const linesFor = (warnDays: readonly number[], now = lastDay) =>
    planAlerts([consentAlerts([end], { ...RULES, warnDays }, now)], []).message;

  it("consent ends soon: `1 day`, and `days` for every other number", () => {
    const line = (days: string) =>
      messageOf(
        `The consent of at least one bank ends in ${days} or less. To see which: pnpm finance:consent status`,
      );
    expect(linesFor([1])).toStrictEqual(line("1 day"));
    expect(linesFor([2])).toStrictEqual(line("2 days"));
    expect(linesFor([11])).toStrictEqual(line("11 days"));
    expect(linesFor([21])).toStrictEqual(line("21 days"));
    expect(linesFor([1000])).toStrictEqual(line("1000 days"));
  });

  it("consent ended, balance gap and check failed, under the fixed subject", () => {
    expect(
      planAlerts(
        [
          consentAlerts([end], RULES, end.validUntil),
          balanceAlerts([
            compared("acc-001", "mismatch", [gap("2026-03-02", "2026-03-03", true)]),
            failed("acc-002"),
          ]),
        ],
        [],
      ).message,
    ).toStrictEqual({
      subject: "Finance: something needs attention",
      lines: [
        "The consent of at least one bank has ended, so its accounts are not imported. To see which: pnpm finance:consent status",
        "The stored transactions of at least one account do not explain a change of its balance. To see it: pnpm finance:check --show-amounts",
        "The balance of at least one account could not be checked. To see which: pnpm finance:check",
      ],
    });
  });

  it("no id, day, code or amount of the input is in the message", () => {
    const { message } = planAlerts(
      [
        consentAlerts(
          [
            consent("MARKER-ENDED", "2026-02-11T12:34:56.789Z"),
            consent("MARKER-SOON", "2026-03-15T22:30:00.000Z"),
          ],
          RULES,
          lastDay,
        ),
        balanceAlerts([
          compared("MARKER-GAP", "mismatch", [gap("2026-02-16", "2026-02-17", true, 7_654_321)]),
          ...CODES.map((code) => failed(`MARKER-${code}`, code)),
          ...REASONS.map((reason) => unknown(`MARKER-${reason}`, reason)),
        ]),
      ],
      ["MARKER-SENT"],
    );
    expect(message?.lines).toEqual([TEXT.ended, TEXT.ending(3), TEXT.gap, TEXT.failed]);
    const words = JSON.stringify(message);
    for (const value of [
      /MARKER/i,
      /2026|02-1|03-15|Feb|Mar\b/,
      /7.?654.?321/,
      /consent-|balance-/,
      ...[...CODES, ...REASONS].map((code) => new RegExp(code)),
    ])
      expect(words).not.toMatch(value);
  });
});

describe("AL9 only alerts that were not sent before are in the message", () => {
  it("a key that was sent is not planned; the others are, in one message", () => {
    expect(planAlerts([found([E3, G1, F])], [G1.key])).toStrictEqual({
      message: messageOf(E3.text, F.text),
      keysIfSent: [F.key, G1.key, E3.key],
      keysIfNotSent: [G1.key],
    });
  });

  it("without new alerts the message is null and the two lists are equal", () => {
    const nothing = { message: null, keysIfSent: [], keysIfNotSent: [] };
    expect(planAlerts([], [])).toStrictEqual(nothing);
    expect(planAlerts([found([]), found([])], [])).toStrictEqual(nothing);
    const both = [G1.key, E14.key];
    for (const all of [[], [found([])], [found([E14]), found([G1])], [found([G1])]])
      expect(planAlerts(all, both)).toStrictEqual({
        message: null,
        keysIfSent: both,
        keysIfNotSent: both,
      });
  });

  it("the lines are in the order of `found` and of `due`, not in that of the keys", () => {
    const ended = ALERT.ended("c2");
    expect(planAlerts([found([E3, ended]), found([G1, F])], []).message).toStrictEqual(
      messageOf(E3.text, ended.text, G1.text, F.text),
    );
    expect(planAlerts([found([F, G1]), found([ended, E3])], []).message).toStrictEqual(
      messageOf(F.text, G1.text, ended.text, E3.text),
    );
  });

  it("each different text comes once, at its first place, and all keys are remembered only if sent", () => {
    const F2 = ALERT.failed("acc-002");
    const other3 = ALERT.ending(3, "c2");
    const due = [E3, G1, other3, E14, G2, F, F2];
    expect(planAlerts([found(due.slice(0, 4)), found(due.slice(4))], [])).toStrictEqual({
      message: messageOf(E3.text, G1.text, E14.text, F.text),
      keysIfSent: [F, F2, G1, G2, E14, E3, other3].map(({ key }) => key),
      keysIfNotSent: [],
    });
  });

  it("a text is still in the message when only another alert with it was sent before", () => {
    expect(planAlerts([found([E3, ALERT.ending(3, "c2")])], [E3.key]).message).toStrictEqual(
      messageOf(E3.text),
    );
  });

  it("of several alerts with one key, the first one counts", () => {
    const first = { key: "other:x", text: "first text" };
    const second = { key: "other:x", text: "second text" };
    const plan = {
      message: messageOf("first text"),
      keysIfSent: ["other:x"],
      keysIfNotSent: [],
    };
    expect(planAlerts([found([first, second])], [])).toStrictEqual(plan);
    expect(planAlerts([found([first]), found([second])], [])).toStrictEqual(plan);
  });
});

describe("AL10 what is over is forgotten", () => {
  it("a key that is over is in neither list, whether there is a message or not", () => {
    expect(planAlerts([found([], [F.key])], [F.key, G1.key])).toStrictEqual({
      message: null,
      keysIfSent: [G1.key],
      keysIfNotSent: [G1.key],
    });
    expect(planAlerts([found([E3]), found([], [F.key])], [F.key, G1.key])).toStrictEqual({
      message: messageOf(E3.text),
      keysIfSent: [G1.key, E3.key],
      keysIfNotSent: [G1.key],
    });
    // One that was never sent has no effect.
    expect(planAlerts([found([], [F.key])], [G1.key])).toStrictEqual({
      message: null,
      keysIfSent: [G1.key],
      keysIfNotSent: [G1.key],
    });
  });

  it("an error is one alert for as long as it lasts, and a later one is a new alert", () => {
    const runs = [
      { check: failed("acc-001", "storage"), lines: [TEXT.failed] },
      { check: failed("acc-001", "storage"), lines: [] },
      { check: failed("acc-001", "stored-invalid"), lines: [] },
      { check: unknown("acc-001", "too-few-balances"), lines: [] },
      { check: failed("acc-001", "stored-invalid"), lines: [TEXT.failed] },
      { check: compared("acc-001", "equal"), lines: [] },
      { check: failed("acc-001", "amount-out-of-range"), lines: [TEXT.failed] },
    ];
    let sent: readonly string[] = [];
    for (const [i, { check, lines }] of runs.entries()) {
      const plan = planAlerts([balanceAlerts([check])], sent);
      expect(plan.message?.lines ?? [], `run ${String(i + 1)}`).toEqual(lines);
      sent = plan.keysIfSent;
      expect(sent).toEqual(check.result.kind === "error" ? [failedKey("acc-001")] : []);
    }
  });

  it("a gap that was reported and then solved is not reported again when it comes back", () => {
    const mismatch = balanceAlerts([
      compared("acc-001", "mismatch", [gap("2026-03-02", "2026-03-03", true)]),
    ]);
    const solved = balanceAlerts([compared("acc-001", "equal")]);
    const first = planAlerts([mismatch], []);
    expect(first.message).toStrictEqual(messageOf(TEXT.gap));
    const second = planAlerts([solved], first.keysIfSent);
    expect(second.keysIfSent).toEqual([G1.key]);
    expect(planAlerts([mismatch], second.keysIfSent).message).toBeNull();
  });

  it("a key that is both over and due counts as not over, whichever comes first", () => {
    for (const all of [
      [found([F], [F.key])],
      [found([F]), found([], [F.key])],
      [found([], [F.key]), found([F])],
    ]) {
      expect(planAlerts(all, [F.key])).toStrictEqual({
        message: null,
        keysIfSent: [F.key],
        keysIfNotSent: [F.key],
      });
      expect(planAlerts(all, [])).toStrictEqual({
        message: messageOf(F.text),
        keysIfSent: [F.key],
        keysIfNotSent: [],
      });
    }
  });

  it("a key of an unknown form stays", () => {
    const unknownKeys = ["", "consent-ended", "other:x", "tax-card-gap:2030:0:5"];
    const plan = planAlerts([found([E3], [F.key])], unknownKeys);
    expect(plan.keysIfNotSent).toEqual(unknownKeys);
    expect(plan.keysIfSent).toEqual([
      "",
      "consent-ended",
      E3.key,
      "other:x",
      "tax-card-gap:2030:0:5",
    ]);
  });

  it("both lists are ascending in code-unit order and without repeats", () => {
    // A locale puts "a" before "B"; an order by code point puts the emoji (two code units, D83D first) last.
    const ascending = ["10", "9", "B", "a", "\u{1F600}", "\uFF5E"];
    const mixed = ["\uFF5E", "a", "9", "\u{1F600}", "B", "10", "a", "9", "9"];
    expect(planAlerts([], mixed)).toStrictEqual({
      message: null,
      keysIfSent: ascending,
      keysIfNotSent: ascending,
    });
    const alerts = mixed.map((key) => ({ key, text: TEXT.gap }));
    const plan = planAlerts([found(alerts)], ["a", "B", "a"]);
    expect(plan.keysIfSent).toEqual(ascending);
    expect(plan.keysIfNotSent).toEqual(["B", "a"]);
    expect(keysOf(alerts)).toEqual(mixed);
  });
});
