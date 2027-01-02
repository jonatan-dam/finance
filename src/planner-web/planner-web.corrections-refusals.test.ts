// T218 planner-web: corrections and withdrawals that are refused, the order of the steps, the errors of the store and the
// current day (src/planner-web/SPEC.md § Correcting and withdrawing investments, Saving a correction; criteria W167 and W169,
// examples L15, L16 and L24). That the typed text, the choices and `revision` come back is checked by `expectFormAgain`.
// Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { movement, noFund, stored, value } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Action,
  ACTIONS,
  addTo,
  ENTRIES,
  type EntryPath,
  expectChanged,
  expectFormAgain,
  expectNothingToStore,
  expectStored,
  FUND_MESSAGE,
  openForm,
  OPENING_B,
  pathOf,
  PURCHASE_A,
  sendForm,
  TYPE_MESSAGE,
  VALUE_A,
  worldWith,
} from "../../tests/helpers/planner-web-corrections.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerOf,
  expectTextPage,
  MESSAGES,
  NOT_COMPLETE,
  NOT_STORED,
  STORED,
  TO_OVERVIEW,
  type World,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fundPath } from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Fields, post } from "../../tests/helpers/planner-web.js";
import type { RepositoryError } from "./index.js";

const ERROR_KINDS = [
  "not-found",
  "already-exists",
  "revision-conflict",
  "storage",
] as const satisfies readonly RepositoryError["kind"][];
const HOME = ["/", "All scenarios"] as const;

/** The six forms: each of the three entries of `ENTRIES`, corrected and withdrawn. */
const FORMS = ENTRIES.flatMap((entry) =>
  ACTIONS.map((action): [EntryPath, Action] => [entry, action]),
);
/** A change that each form saves; a withdrawal reads no field but `revision`. */
const CHANGE = { amount: "950" };
const back = ([fundId]: EntryPath) => [fundPath(fundId), "Back to the fund"] as const;

const FUTURE: EntryPath = ["fund-a", "values/2030-07-01"];
const futureValue = stored(value("A", "07-01", 50_000));

// ---- W167 ----

describe("W167 refused corrections (L15)", () => {
  it.each<[string, EntryPath, Fields, readonly string[]]>([
    ["a fund that was never entered", PURCHASE_A, { fund: "fund-d" }, [FUND_MESSAGE]],
    ["no fund", PURCHASE_A, { fund: "" }, [FUND_MESSAGE]],
    ["a fund of another form", PURCHASE_A, { fund: "Fund A" }, [FUND_MESSAGE]],
    ["the type fee", PURCHASE_A, { type: "fee" }, [TYPE_MESSAGE]],
    ["no type", PURCHASE_A, { type: "" }, [TYPE_MESSAGE]],
    ["the type Sale", PURCHASE_A, { type: "Sale" }, [TYPE_MESSAGE]],
    [
      "no day and no amount",
      PURCHASE_A,
      { day: "", amount: "" },
      [MESSAGES.day, MESSAGES.amountUnread],
    ],
    ["the amount 0", PURCHASE_A, { amount: "0" }, [MESSAGES.amountOfMovement]],
    ["1 øre too much", PURCHASE_A, { amount: "1000000000,01" }, [MESSAGES.amountOfMovement]],
    ["the day after today", PURCHASE_A, { day: "2030-07-01" }, [MESSAGES.future]],
    ["a value without an amount", VALUE_A, { amount: "" }, [MESSAGES.amountUnread]],
    ["a value of 1 øre too much", VALUE_A, { amount: "1000000000,01" }, [MESSAGES.amountTooLarge]],
    ["a value of a fund that is not there", VALUE_A, { fund: "fund-d" }, [FUND_MESSAGE]],
    ["a value without a fund", VALUE_A, { fund: "" }, [FUND_MESSAGE]],
    ["a value moved to after today", VALUE_A, { day: "2030-07-01" }, [MESSAGES.future]],
    ["an opening without a day", OPENING_B, { day: "", amount: "" }, [MESSAGES.day]],
    ["an opening of 1,000", OPENING_B, { amount: "1,000" }, [MESSAGES.amountUnread]],
    [
      "an opening of 1 øre too much",
      OPENING_B,
      { amount: "1000000000,01" },
      [MESSAGES.amountTooLarge],
    ],
    ["an opening after today", OPENING_B, { day: "2030-07-01" }, [MESSAGES.future]],
    ["a day before 1900", VALUE_A, { day: "1899-12-31" }, [MESSAGES.day]],
    ["a day that does not exist", PURCHASE_A, { day: "2030-02-30" }, [MESSAGES.day]],
  ])("%s", async (_name, entry, typed, messages) => {
    const world = await worldWith();
    await expectFormAgain(world, await openForm(world, entry), typed, messages);
  });

  it("the form keeps another fund and type that were chosen, and the title and note of what counts now", async () => {
    const world = await worldWith();
    const opened = await openForm(world, PURCHASE_A);
    // `expectFormAgain` checks the choices and the title "Correct: Purchase".
    const typed = { fund: "fund-b", type: "sale", amount: "x" };
    await expectFormAgain(world, opened, typed, [MESSAGES.amountUnread]);
  });

  it("revision comes back as posted, never a newer one, so a change is still seen", async () => {
    const world = await worldWith();
    const opened = await openForm(world, VALUE_A);
    expect(opened.fields.revision).toBe("8");
    addTo(world, stored(value("A", "02-01", 80_000)));
    await expectFormAgain(world, opened, { day: "2030-02-01", amount: "x" }, [
      MESSAGES.amountUnread,
    ]);
    await expectChanged(world, opened, { day: "2030-02-01" });
  });
});

describe("W167 a value with a day after today (L16)", () => {
  it("it can neither be withdrawn nor corrected to an earlier day, and both can be done when its day has come", async () => {
    const none = stored(value("A", "07-01", null));
    for (const [action, typed, documents] of [
      ["withdraw", {}, [none]],
      ["correct", { day: "2030-06-30" }, [none, stored(value("A", "06-30", 50_000))]],
    ] as const) {
      const world = await worldWith(futureValue);
      const opened = await openForm(world, FUTURE, action);
      await expectFormAgain(world, opened, typed, [MESSAGES.future]);
      world.h.today.day = "2030-07-01";
      await expectStored(world, opened, typed, documents);
    }
  });

  it("a movement with a day after today can be withdrawn", async () => {
    const world = await worldWith(stored(movement("a-m2", "sale", "A", "07-01", 100)));
    const opened = await openForm(world, ["fund-a", "movements/a-m2"], "withdraw");
    const none = { version: 1, kind: "movement", movementId: "a-m2", movement: null };
    await expectStored(world, opened, {}, [none]);
  });
});

// ---- W169 ----

describe("W169 a form that is not complete (step 4)", () => {
  it.each(["", "01", "-1", "1.0", " 8", "8 ", "1e1", "x", "1000000000"])(
    "the revision %j, in every form",
    async (revision) => {
      const world = await worldWith();
      for (const [entry, action] of FORMS) {
        const opened = await openForm(world, entry, action);
        const sent = () => sendForm(world, opened, { ...CHANGE, revision });
        const { response, added } = await answerOf(world, sent, 422);
        expect(added).toEqual([]);
        expectTextPage(response, "Not saved", NOT_COMPLETE, back(entry));
      }
    },
  );

  it("the revisions 9 and 999999999 have the right form, but are ahead of the store: 409 in every form", async () => {
    const world = await worldWith();
    for (const [entry, action] of FORMS) {
      const opened = await openForm(world, entry, action);
      for (const revision of ["9", "999999999"])
        await expectChanged(world, opened, { ...CHANGE, revision });
    }
  });
});

describe("W169 the first step that holds gives the answer (L24)", () => {
  /** Sends these fields to a path that has no form to open. */
  const sendTo = ({ h, s }: World, entry: EntryPath, action: Action, fields: Fields) =>
    post(h, pathOf(entry, action), fields, s);
  const NOTHING_TYPED = { revision: "", day: "", amount: "" };
  const M9: EntryPath = ["fund-a", "movements/m9"];

  it.each(ACTIONS)("%s: 1 before 2, and 2 before 3", async (action) => {
    const world = await worldWith();
    world.h.investments.documents = [{ version: 2 }];
    const sent = () => sendTo(world, M9, action, NOTHING_TYPED);
    await answerOf(world, sent, 500, "investments-error");
    world.h.investments.failure = { kind: "storage" };
    await answerOf(world, sent, 500, "storage-error");
  });

  it.each(ACTIONS)("%s: 3 before 4, for movements/m9 without revision", async (action) => {
    const world = await worldWith();
    await answerOf(world, () => sendTo(world, M9, action, NOTHING_TYPED), 404);
  });

  it("4 before 6, and 4 before 5: without revision, a form without a day, and a withdrawal that was saved already", async () => {
    const world = await worldWith();
    const correction = await openForm(world, PURCHASE_A);
    const withdrawal = await openForm(world, PURCHASE_A, "withdraw");
    const none = { revision: "" };
    for (const sent of [
      () => sendForm(world, correction, { ...none, day: "" }),
      async () => {
        expect((await sendForm(world, withdrawal)).status).toBe(303);
        world.h.investments.calls.length = 0;
        world.h.logs.length = 0;
        return sendForm(world, withdrawal, none);
      },
    ]) {
      const response = await sent();
      expect(response.status).toBe(422);
      expectTextPage(response, "Not saved", NOT_COMPLETE, back(PURCHASE_A));
    }
  });

  it("5 before 7 and 9: a value after today that was withdrawn already, also with a revision ahead of the store", async () => {
    const world = await worldWith(futureValue);
    const opened = await openForm(world, FUTURE, "withdraw");
    addTo(world, stored(value("A", "07-01", null)));
    await expectNothingToStore(world, opened);
    await expectNothingToStore(world, opened, { revision: "11" });
    expect(world.h.today.calls).toBe(0);
  });

  it("6 before 7: with the fund fund-d and no day, only the message for the day", async () => {
    const world = await worldWith();
    const opened = await openForm(world, PURCHASE_A);
    await expectFormAgain(world, opened, { fund: "fund-d", day: "" }, [MESSAGES.day]);
    await expectFormAgain(world, opened, { type: "fee", amount: "x" }, [MESSAGES.amountUnread]);
  });

  it("6 and 7 give the answer of 9 when the entry changed: revision 9 with no day, and with fund-d", async () => {
    const world = await worldWith();
    for (const entry of [PURCHASE_A, VALUE_A]) {
      const opened = await openForm(world, entry);
      await expectChanged(world, opened, { revision: "9", day: "" });
      await expectChanged(world, opened, { revision: "9", fund: "fund-d" });
      await expectChanged(world, opened, { revision: "9", day: "2030-07-01" });
    }
    const later = await openForm(world, PURCHASE_A);
    addTo(world, stored(movement("a-m1", "purchase", "A", "01-10", 110_000)));
    await expectChanged(world, later, { fund: "fund-d" });
  });

  it("6 and 7 show the form again when only the key to which a value is moved changed", async () => {
    const world = await worldWith();
    const opened = await openForm(world, VALUE_A);
    addTo(world, stored(value("A", "02-01", 80_000)));
    const day = "2030-02-01";
    await expectFormAgain(world, opened, { day, amount: "x" }, [MESSAGES.amountUnread]);
    const tooMuch = { day, amount: "1000000000,01" };
    await expectFormAgain(world, opened, tooMuch, [MESSAGES.amountTooLarge]);
  });

  it("7 before 8: a value after today that is sent as it was opened is refused", async () => {
    const world = await worldWith(futureValue);
    await expectFormAgain(world, await openForm(world, FUTURE), {}, [MESSAGES.future]);
  });

  it("8 before 9: content that counts already is as saved, also with revision 9, and at another fund than that of the path", async () => {
    const world = await worldWith();
    for (const entry of ENTRIES)
      await expectNothingToStore(world, await openForm(world, entry), { revision: "9" });

    // movements/b-m1 under A: the key is stored, but the entry counts for B.
    const ofB = { fund: "fund-b", type: "purchase", day: "2030-01-10", revision: "8" };
    const path = pathOf(["fund-a", "movements/b-m1"]);
    const opened = { ...(await openForm(world, PURCHASE_A)), path };
    await expectNothingToStore(world, opened, { ...ofB, amount: "1000" }, "fund-b");
    await expectChanged(world, opened, { ...ofB, amount: "1100" });
  });

  it("9 before 10: another value of the new day gives 409 when it was added since, and 422 when it was there", async () => {
    const world = await worldWith();
    const opened = await openForm(world, VALUE_A);
    addTo(world, stored(value("A", "02-01", 80_000)));
    await expectChanged(world, opened, { day: "2030-02-01" });
    const again = await openForm(world, VALUE_A);
    await expectFormAgain(world, again, { day: "2030-02-01" }, [MESSAGES.dayTaken]);
  });

  it("10 before 11: with an add that would fail, a day that has a value gives 422 and add is not called", async () => {
    const world = await worldWith();
    world.h.investments.addFailure = { kind: "storage" };
    const opened = await openForm(world, VALUE_A);
    await expectFormAgain(world, opened, { day: "2030-02-28" }, [MESSAGES.dayTaken]);
  });
});

describe("W169 errors of the store", () => {
  it.each(ERROR_KINDS)(
    "list gives %s: 500, storage-error, the stated page, and no add",
    async (kind) => {
      const world = await worldWith();
      for (const [entry, action] of FORMS) {
        const opened = await openForm(world, entry, action);
        world.h.investments.failure = { kind };
        const sent = () => sendForm(world, opened, CHANGE);
        const { response, added } = await answerOf(world, sent, 500, "storage-error");
        expect(added).toEqual([]);
        expectTextPage(response, "Error", "The investments are not available.", HOME);
        world.h.investments.failure = null;
      }
    },
  );

  it.each(ERROR_KINDS)(
    "add gives %s: 500, storage-error, the stated page, and nothing stored",
    async (kind) => {
      const world = await worldWith();
      world.h.investments.addFailure = { kind };
      for (const [entry, action] of FORMS) {
        const opened = await openForm(world, entry, action);
        const sent = () => sendForm(world, opened, CHANGE);
        const { response, added } = await answerOf(world, sent, 500, "storage-error");
        expect(added).toHaveLength(1);
        expectTextPage(response, "Error", NOT_STORED, TO_OVERVIEW);
      }
      // As the page says, the same form can be sent again.
      const opened = await openForm(world, VALUE_A);
      world.h.investments.addFailure = null;
      const moved = [stored(value("A", "01-31", null)), stored(value("A", "02-01", 90_000))];
      await expectStored(world, opened, { day: "2030-02-01" }, moved);
    },
  );

  it("stored-invalid: 500, investments-error, the stated page, and no add", async () => {
    const world = await worldWith();
    for (const [entry, action] of FORMS) {
      const opened = await openForm(world, entry, action);
      world.h.investments.documents = [...STORED, { version: 2 }];
      const sent = () => sendForm(world, opened, CHANGE);
      const { response, added } = await answerOf(world, sent, 500, "investments-error");
      expect(added).toEqual([]);
      const text =
        "The stored investment entries cannot be used, so no figure is shown. Nothing was changed.";
      expectTextPage(response, "Error", text, HOME);
      world.h.investments.documents = STORED;
    }
  });

  it.each(["list", "add"] as const)(
    "an exception from %s: 500 and internal-error",
    async (from) => {
      const world = await worldWith();
      const opened = await openForm(world, VALUE_A, "withdraw");
      const error = new RangeError("synthetic exception text");
      world.h.investments[from === "list" ? "failure" : "addFailure"] = error;
      const sent = () => sendForm(world, opened);
      const { response } = await answerOf(world, sent, 500, "internal-error");
      expect(response.body).not.toContain("synthetic exception text");
    },
  );
});

describe("W169 the current day", () => {
  it.each(FORMS)("%s, %s: a POST that saves calls today once", async (entry, action) => {
    const world = await worldWith();
    const opened = await openForm(world, entry, action);
    expect(world.h.today.calls).toBe(0);
    await answerOf(world, () => sendForm(world, opened, CHANGE), 303);
    expect(world.h.today.calls).toBe(1);
  });

  it("today is called once by each POST that reaches step 7, whatever its answer, and by no other", async () => {
    const world = await worldWith();
    const { h } = world;
    const opened = await openForm(world, VALUE_A);
    const withdrawal = await openForm(world, PURCHASE_A, "withdraw");
    const callsFor = async (status: number, typed: Fields, form = opened): Promise<number> => {
      const before = h.today.calls;
      const event = status === 500 ? "storage-error" : null;
      await answerOf(world, () => sendForm(world, form, typed), status, event);
      return h.today.calls - before;
    };
    // Steps 3, 4 and 6, also when step 6 gives the answer of step 9.
    const gone = { ...opened, path: pathOf(["fund-d", VALUE_A[1]]) };
    expect(await callsFor(404, {}, gone)).toBe(0);
    expect(await callsFor(422, { revision: "01" })).toBe(0);
    expect(await callsFor(422, { amount: "x" })).toBe(0);
    expect(await callsFor(409, { amount: "x", revision: "9" })).toBe(0);
    // Steps 7 to 12; a value that is moved has two documents and still asks once.
    expect(await callsFor(422, { fund: "fund-d" })).toBe(1);
    expect(await callsFor(303, {})).toBe(1);
    expect(await callsFor(409, { amount: "1", revision: "9" })).toBe(1);
    expect(await callsFor(422, { day: "2030-02-28" })).toBe(1);
    h.investments.addFailure = { kind: "storage" };
    expect(await callsFor(500, { day: "2030-02-01" })).toBe(1);
    h.investments.addFailure = null;
    expect(await callsFor(303, { day: "2030-02-01" })).toBe(1);
    // Step 5
    expect(await callsFor(303, {}, withdrawal)).toBe(1);
    expect(await callsFor(303, {}, withdrawal)).toBe(0);
    // Steps 1 and 2
    h.investments.failure = { kind: "storage" };
    expect(await callsFor(500, {})).toBe(0);
  });

  it.each(FORMS)(
    "%s, %s: with a today that throws, the answer is 500 internal-error and add is not called",
    async (entry, action) => {
      const world = await worldWith();
      const opened = await openForm(world, entry, action);
      world.h.today.day = new RangeError("synthetic exception text");
      const sent = () => sendForm(world, opened, CHANGE);
      const { response, added } = await answerOf(world, sent, 500, "internal-error");
      expect(added).toEqual([]);
      expect(response.body).not.toContain("synthetic exception text");
    },
  );

  it("a fund that was withdrawn is 404 before anything is read from the form", async () => {
    const world = await worldWith(stored(noFund("A")));
    const sent = () => post(world.h, pathOf(PURCHASE_A), { day: "x" }, world.s);
    await answerOf(world, sent, 404);
    expect(world.h.today.calls).toBe(0);
  });
});
