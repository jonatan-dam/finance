// T218 planner-web: what correcting and withdrawing an investment entry saves, and a form that is sent twice or after a change
// (src/planner-web/SPEC.md § Correcting and withdrawing investments, What each correction saves and Saving a correction;
// criteria W164, W165, W166 and W168, examples L5 to L11, L14 and L17 to L23). Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fund,
  movement,
  noFund,
  noMovement,
  noOpening,
  opening,
  stored,
  value,
} from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACTIONS,
  addTo,
  ENTRIES,
  type EntryPath,
  expectChanged,
  expectFormAgain,
  expectNothingToStore,
  expectStored,
  FUND_MESSAGE,
  NEWEST_A,
  openForm,
  OPENING_B,
  PURCHASE_A,
  sendForm,
  VALUE_A,
  worldWith,
} from "../../tests/helpers/planner-web-corrections.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { answerOf, MESSAGES, type World } from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  figures,
  fundPath,
  linksIn,
  nb,
  tableOf,
  UNKNOWN,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Fields, page } from "../../tests/helpers/planner-web.js";

const noValueA = stored(value("A", "01-31", null));

type Case = {
  readonly entry: EntryPath;
  readonly typed: Fields;
  readonly documents: readonly unknown[];
  readonly toFund?: string;
};
/** L5 to L11: what is typed, and what is saved. */
const CORRECTIONS: Readonly<Record<string, Case>> = {
  "L5, another amount": {
    entry: PURCHASE_A,
    typed: { amount: "900" },
    documents: [stored(movement("a-m1", "purchase", "A", "01-10", 90_000))],
  },
  "L6, another type, day and amount": {
    entry: PURCHASE_A,
    typed: { type: "sale", day: "2030-01-11", amount: "900" },
    documents: [stored(movement("a-m1", "sale", "A", "01-11", 90_000))],
  },
  "L7, another fund": {
    entry: PURCHASE_A,
    typed: { fund: "fund-b" },
    documents: [stored(movement("a-m1", "purchase", "B", "01-10", 100_000))],
    toFund: "fund-b",
  },
  "L8, an opening with another day and no amount": {
    entry: OPENING_B,
    typed: { day: "2029-11-30", amount: "" },
    documents: [stored(opening("B", "2029-11-30", null))],
  },
  "L9, another value": {
    entry: VALUE_A,
    typed: { amount: "950" },
    documents: [stored(value("A", "01-31", 95_000))],
  },
  "L10, a value of another day": {
    entry: VALUE_A,
    typed: { day: "2030-02-01" },
    documents: [noValueA, stored(value("A", "02-01", 90_000))],
  },
  "L10, a value of another fund": {
    entry: VALUE_A,
    typed: { fund: "fund-b" },
    documents: [noValueA, stored(value("B", "01-31", 90_000))],
    toFund: "fund-b",
  },
};
const CASES = Object.entries(CORRECTIONS);

/** L14: the three withdrawals. */
const WITHDRAWALS = [
  ["the purchase of A", PURCHASE_A, stored(noMovement("a-m1"))],
  ["the newest value of A", NEWEST_A, stored(value("A", "02-28", null))],
  ["the opening of B", OPENING_B, stored(noOpening("B"))],
] as const;

const fundPage = ({ h, s }: World, id: string) => page(h, fundPath(id), s);

// ---- W164 ----

describe("W164 what a correction saves (L5 to L9)", () => {
  it.each(CASES.filter(([name]) => !name.startsWith("L10")))(
    "%s: one call of add with exactly the document, and the page of its fund",
    async (_name, { entry, typed, documents, toFund }) => {
      const world = await worldWith();
      await expectStored(world, await openForm(world, entry), typed, documents, toFund);
    },
  );

  it("L5: fund A then has the new amount and gain", async () => {
    const world = await worldWith();
    const opened = await openForm(world, PURCHASE_A);
    expect((await sendForm(world, opened, { amount: "900" })).status).toBe(303);
    expect(figures(await fundPage(world, "fund-a"))).toMatchObject({
      "fund.paidIn": nb("900,00 kr"),
      "fund.gain": nb("+200,00 kr"),
    });
  });

  it("L7: the movement then counts for fund B, and no longer for fund A", async () => {
    const world = await worldWith();
    const opened = await openForm(world, PURCHASE_A);
    expect((await sendForm(world, opened, { fund: "fund-b" })).status).toBe(303);
    expect(figures(await fundPage(world, "fund-b"))).toMatchObject({
      "fund.paidIn": nb("7 000,00 kr"),
      "fund.gain": nb("-500,00 kr"),
    });
    expect(figures(await fundPage(world, "fund-a"))["fund.paidIn"]).toBe(UNKNOWN.paidInNotEntered);
  });

  it("a day and an amount are read as in the forms for entering: spaces at the ends, a point, and groups", async () => {
    const world = await worldWith();
    const typed = { day: " 2030-01-12 ", amount: " 1 234.5 " };
    const documents = [stored(movement("a-m1", "purchase", "A", "01-12", 123_450))];
    await expectStored(world, await openForm(world, PURCHASE_A), typed, documents);
  });

  it.each([
    [OPENING_B, [stored(opening("B", "2029-12-31", 0))]],
    [VALUE_A, [stored(value("A", "01-31", 0))]],
  ] as const)("the amount 0 of %s is saved as 0, and not as unknown", async (entry, documents) => {
    const world = await worldWith();
    await expectStored(world, await openForm(world, entry), { amount: "0" }, documents);
  });

  it("the largest amount is saved, for each kind", async () => {
    const largest = 100_000_000_000;
    for (const [entry, document] of [
      [PURCHASE_A, movement("a-m1", "purchase", "A", "01-10", largest)],
      [VALUE_A, value("A", "01-31", largest)],
      [OPENING_B, opening("B", "2029-12-31", largest)],
    ] as const) {
      const world = await worldWith();
      const typed = { amount: "1 000 000 000,00" };
      await expectStored(world, await openForm(world, entry), typed, [stored(document)]);
    }
  });

  it("the form of an opening reads no fund and no type: they have no field there", async () => {
    const world = await worldWith();
    const typed = { amount: "1", fund: "fund-a", type: "sale" };
    const documents = [stored(opening("B", "2029-12-31", 100))];
    await expectStored(world, await openForm(world, OPENING_B), typed, documents);
  });
});

// ---- W165 ----

describe("W165 a value that is moved (L10 and L11)", () => {
  it.each(CASES.filter(([name]) => name.startsWith("L10")))(
    "%s: null for the old key first, then the value, with one call of add",
    async (_name, { entry, typed, documents, toFund }) => {
      const world = await worldWith();
      await expectStored(world, await openForm(world, entry), typed, documents, toFund);
    },
  );

  it("to another fund and day at once, and the pages of both funds show it", async () => {
    const world = await worldWith();
    const typed = { fund: "fund-b", day: "2030-03-31", amount: "7 000" };
    const documents = [noValueA, stored(value("B", "03-31", 700_000))];
    await expectStored(world, await openForm(world, VALUE_A), typed, documents, "fund-b");
    const days = async (id: string) =>
      tableOf(await fundPage(world, id), "Values").rows.map(([day]) => day);
    expect(await days("fund-a")).toEqual(["2030-02-28"]);
    expect(await days("fund-b")).toEqual(["2030-02-28", "2030-03-31"]);
  });

  it("L11: to a day with another value nothing is saved, and with the same value both documents are", async () => {
    const world = await worldWith();
    const opened = await openForm(world, VALUE_A);
    await expectFormAgain(world, opened, { day: "2030-02-28" }, [MESSAGES.dayTaken]);
    const toB = { fund: "fund-b", day: "2030-02-28" };
    await expectFormAgain(world, opened, toB, [MESSAGES.dayTaken]);
    const documents = [noValueA, stored(value("A", "02-28", 110_000))];
    await expectStored(world, opened, { day: "2030-02-28", amount: "1100" }, documents);
  });

  it("to a day whose value was withdrawn before the form was opened: saved", async () => {
    const world = await worldWith(stored(value("A", "02-28", null)));
    const documents = [noValueA, stored(value("A", "02-28", 90_000))];
    const opened = await openForm(world, VALUE_A);
    await expectStored(world, opened, { day: "2030-02-28" }, documents);
  });
});

// ---- W166 ----

describe("W166 a withdrawal (L14)", () => {
  it.each(WITHDRAWALS)(
    "%s: the key with null, and the page of its fund",
    async (_n, entry, none) => {
      const world = await worldWith();
      await expectStored(world, await openForm(world, entry, "withdraw"), {}, [none]);
    },
  );

  it("the pages of the funds then have the stated figures and do not show the entry", async () => {
    const shownAfter = async (entry: EntryPath) => {
      const world = await worldWith();
      const opened = await openForm(world, entry, "withdraw");
      expect((await sendForm(world, opened)).status).toBe(303);
      return fundPage(world, entry[0]);
    };
    const withoutPurchase = await shownAfter(PURCHASE_A);
    expect(figures(withoutPurchase)["fund.paidIn"]).toBe(UNKNOWN.paidInNotEntered);
    expect(() => tableOf(withoutPurchase, "Movements")).toThrow();

    const withoutNewest = await shownAfter(NEWEST_A);
    expect(figures(withoutNewest)).toMatchObject({
      "fund.value": nb("900,00 kr"),
      "fund.day": "2030-01-31",
      "fund.gain": nb("-100,00 kr"),
    });
    expect(tableOf(withoutNewest, "Values").rows.map(([day]) => day)).toEqual(["2030-01-31"]);

    const withoutOpening = await shownAfter(OPENING_B);
    expect(figures(withoutOpening)["fund.paidIn"]).toBe(nb("1 000,00 kr"));
    expect(linksIn(withoutOpening)).toContainEqual([
      `${fundPath("fund-b")}/enter/opening`,
      "Opening holding",
    ]);
  });

  it("only revision is read: a posted fund, day and amount change nothing", async () => {
    const world = await worldWith();
    const typed = { fund: "fund-b", day: "2030-02-28", amount: "x", type: "sale" };
    await expectStored(world, await openForm(world, VALUE_A, "withdraw"), typed, [noValueA]);
  });
});

// ---- W168 ----

describe("W168 the same form twice, and a form without a change (L17 and L18)", () => {
  it.each(CASES)("L17: %s, sent twice, is saved once", async (_name, saved) => {
    const { entry, typed, documents, toFund } = saved;
    const world = await worldWith();
    const opened = await openForm(world, entry);
    await expectStored(world, opened, typed, documents, toFund);
    await expectNothingToStore(world, opened, typed, toFund);
  });

  it.each(WITHDRAWALS)(
    "L17: the withdrawal of %s, sent twice, is saved once",
    async (_n, entry, none) => {
      const world = await worldWith();
      const opened = await openForm(world, entry, "withdraw");
      await expectStored(world, opened, {}, [none]);
      await expectNothingToStore(world, opened);
    },
  );

  it("L18: a correction that is sent as it was opened adds nothing, also for an opening without an amount", async () => {
    const world = await worldWith();
    for (const entry of ENTRIES) await expectNothingToStore(world, await openForm(world, entry));
    addTo(world, stored(opening("B", "2029-12-31", null)));
    await expectNothingToStore(world, await openForm(world, OPENING_B));
  });

  it("a value that was moved before with the same form is not half done: null alone is not enough", async () => {
    const world = await worldWith();
    const opened = await openForm(world, VALUE_A);
    addTo(world, noValueA);
    await expectChanged(world, opened, { day: "2030-02-01" });
  });
});

describe("W168 an entry that changed after the form was opened (L19 to L22)", () => {
  /** Opens both forms of an entry, then stores `more`. */
  async function openedBefore(entry: EntryPath, ...more: readonly unknown[]) {
    const world = await worldWith();
    const correct = await openForm(world, entry);
    const withdraw = await openForm(world, entry, "withdraw");
    addTo(world, ...more);
    return { world, correct, withdraw };
  }

  it("L19: the entry got another amount: 409 for both, also without a day", async () => {
    const changed = stored(movement("a-m1", "purchase", "A", "01-10", 110_000));
    const { world, correct, withdraw } = await openedBefore(PURCHASE_A, changed);
    await expectChanged(world, correct, { amount: "900" });
    await expectChanged(world, correct);
    await expectChanged(world, correct, { day: "" });
    await expectChanged(world, withdraw);
    // The same content as what counts now is as saved.
    await expectNothingToStore(world, correct, { amount: "1100" });
  });

  it("L19: the same for a value and an opening", async () => {
    for (const [entry, changed] of [
      [VALUE_A, value("A", "01-31", 1)],
      [OPENING_B, opening("B", "2029-12-31", 1)],
    ] as const) {
      const { world, correct, withdraw } = await openedBefore(entry, stored(changed));
      await expectChanged(world, correct);
      await expectChanged(world, correct, { amount: "x" });
      await expectChanged(world, withdraw);
    }
  });

  it("L20: the entry was withdrawn: 409 for the correction, also without a day, and 303 for the withdrawal", async () => {
    for (const [entry, none] of [
      [PURCHASE_A, noMovement("a-m1")],
      [VALUE_A, value("A", "01-31", null)],
      [OPENING_B, noOpening("B")],
    ] as const) {
      const { world, correct, withdraw } = await openedBefore(entry, stored(none));
      await expectChanged(world, correct);
      await expectChanged(world, correct, { day: "" });
      // Also with a revision of now: the entry does not count there.
      await expectChanged(world, correct, { revision: "9" });
      await expectChanged(world, correct, { revision: "9", day: "" });
      await expectNothingToStore(world, withdraw);
    }
  });

  it("L21: the movement belongs to fund B now: 409 for its withdrawal at A, also when B was withdrawn after that", async () => {
    const toB = stored(movement("a-m1", "purchase", "B", "01-10", 100_000));
    const { world, correct, withdraw } = await openedBefore(PURCHASE_A, toB);
    await expectChanged(world, withdraw);
    await expectChanged(world, correct);
    await expectNothingToStore(world, correct, { fund: "fund-b" }, "fund-b");
    addTo(world, stored(noFund("B")));
    await expectChanged(world, withdraw);
    await expectChanged(world, withdraw, { revision: "10" });
  });

  it("L22: the day to which a value is moved got a value: 409; one that got the same value and was moved: 303", async () => {
    const { world, correct } = await openedBefore(VALUE_A, stored(value("A", "02-01", 80_000)));
    await expectChanged(world, correct, { day: "2030-02-01" });
    // The value of 01-31 itself did not change, so it can still be moved elsewhere.
    const documents = [noValueA, stored(value("A", "02-02", 90_000))];
    await expectStored(world, correct, { day: "2030-02-02" }, documents);
    addTo(world, stored(value("A", "02-01", 90_000)));
    await expectNothingToStore(world, correct, { day: "2030-02-01" });
  });

  it("L22: a value that is moved to a day whose new value was withdrawn since: 409", async () => {
    const added = [stored(value("A", "02-01", 80_000)), stored(value("A", "02-01", null))];
    const { world, correct } = await openedBefore(VALUE_A, ...added);
    await expectChanged(world, correct, { day: "2030-02-01" });
  });

  it("L22: a withdrawal that was sent, then the value was entered again: the same page does not withdraw it once more", async () => {
    const world = await worldWith();
    const opened = await openForm(world, VALUE_A, "withdraw");
    await expectStored(world, opened, {}, [noValueA]);
    addTo(world, stored(value("A", "01-31", 90_000)));
    await expectChanged(world, opened);
  });

  it("entries with other keys since do not matter", async () => {
    const others = [
      stored(value("B", "01-31", 1)),
      stored(value("A", "01-30", 1)),
      stored(noMovement("b-m1")),
      stored(opening("A", "2029-12-31", 1)),
      stored(fund("A", "Example new name", "Stocks")),
    ];
    const none = {
      [VALUE_A[1]]: noValueA,
      [PURCHASE_A[1]]: stored(noMovement("a-m1")),
      [OPENING_B[1]]: stored(noOpening("B")),
    };
    for (const entry of ENTRIES) {
      const { world, correct, withdraw } = await openedBefore(entry, ...others);
      await expectNothingToStore(world, correct);
      await expectStored(world, withdraw, {}, [none[entry[1]]]);
    }
  });
});

describe("W168 a fund that was withdrawn since (L23)", () => {
  it("the form is sent with the withdrawn fund B: the message for the fund, and 'Choose a fund' is selected", async () => {
    for (const entry of [PURCHASE_A, VALUE_A]) {
      const world = await worldWith();
      const opened = await openForm(world, entry);
      addTo(world, stored(noFund("B")));
      const { response, added } = await answerOf(
        world,
        () => sendForm(world, opened, { fund: "fund-b" }),
        422,
      );
      expect(added).toEqual([]);
      expect(response.body).not.toContain("fund-b");
      // Opened now, the form has the same options, so it can be compared with it.
      const now = await openForm(world, entry);
      const typed = { fund: "fund-b", revision: "8" };
      await expectFormAgain(world, now, typed, [FUND_MESSAGE]);
    }
  });

  it("the fund in the path was withdrawn: 404 for both forms", async () => {
    const world = await worldWith();
    const opened = [];
    for (const action of ACTIONS) opened.push(await openForm(world, PURCHASE_A, action));
    addTo(world, stored(noFund("A")));
    for (const form of opened) await answerOf(world, () => sendForm(world, form), 404);
  });
});
