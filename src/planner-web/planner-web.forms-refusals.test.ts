// T216 planner-web: investment forms that are refused, the order of the steps, and the errors of the store
// (src/planner-web/SPEC.md § Investment forms, Saving; criteria W156 and W159, examples K10 to K17 and K23). That the typed
// text, `revision` and the id come back is checked by `expectRefused`. Every fund, day and amount is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { movement, stored, value } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  answerOf,
  ENTRY_KINDS,
  expectRefused,
  expectSaved,
  expectSavedAlready,
  expectTextPage,
  FORM_KINDS,
  formPath,
  idField,
  MESSAGES,
  MOVEMENT_KINDS,
  newIdOf,
  NOT_COMPLETE,
  NOT_STORED,
  open,
  send,
  STORED,
  TO_FUND_A,
  TO_OVERVIEW,
  VALID,
  type World,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { signedIn } from "../../tests/helpers/planner-web.js";
import type { RepositoryError } from "./index.js";

const ERROR_KINDS = [
  "not-found",
  "already-exists",
  "revision-conflict",
  "storage",
] as const satisfies readonly RepositoryError["kind"][];
const HOME = ["/", "All scenarios"] as const;
const world = (): Promise<World> => signedIn({ investments: STORED });

// ---- W156 ----

describe("W156 refused forms (K10 to K17)", () => {
  it.each(MOVEMENT_KINDS)(
    "K10: %s without a day and an amount has both messages, the day first",
    async (kind) => {
      const at = await world();
      await expectRefused(
        at,
        await open(at, kind),
        ["", ""],
        [MESSAGES.day, MESSAGES.amountUnread],
      );
    },
  );

  it.each(MOVEMENT_KINDS)(
    "K11: %s with 0, and with one øre more than the largest amount",
    async (kind) => {
      const at = await world();
      const opened = await open(at, kind);
      for (const typed of ["0", "1000000000,01", "999 999 999 999,99"])
        await expectRefused(at, opened, ["2030-06-01", typed], [MESSAGES.amountOfMovement]);
    },
  );

  it.each(["value", "opening"] as const)(
    "K12: %s with one øre more than the largest amount, and with the largest",
    async (kind) => {
      const at = await world();
      const opened = await open(at, kind);
      await expectRefused(at, opened, ["2030-06-01", "1000000000,01"], [MESSAGES.amountTooLarge]);
      await answerOf(at, () => send(at, opened, ["2030-06-01", "1000000000,00"]), 303);
    },
  );

  it.each(ENTRY_KINDS)("K13: %s with the day after today", async (kind) => {
    const at = await world();
    await expectRefused(at, await open(at, kind), ["2030-07-01", "500"], [MESSAGES.future]);
  });

  it.each([
    ["K14", "  ", "Bonds", MESSAGES.name],
    ["K14", "", "", MESSAGES.name],
    ["K14", "a".repeat(101), "", MESSAGES.name],
    ["a control character", "Example\u0007", "", MESSAGES.name],
    ["K14", "Example fund B", "", MESSAGES.nameTaken],
    ["the name of a fund, with spaces", " Example fund A ", "Bonds", MESSAGES.nameTaken],
    ["K17", "Example fund C", "a".repeat(101), MESSAGES.group],
    ["a name and a group, the first failure only", "", "a".repeat(101), MESSAGES.name],
  ])("%s: a new fund with the name %j and the group %j", async (_name, name, group, message) => {
    const at = await world();
    await expectRefused(at, await open(at, "new-fund"), [name, group], [message]);
  });

  it.each([
    ["another day", "2029-12-30", "5 000"],
    ["another amount", "2029-12-31", "5 001"],
    ["no amount", "2029-12-31", ""],
  ])("K15: an opening of B, which has one, with %s", async (_name, day, amount) => {
    const at = await world();
    const opened = await open(at, "opening", "fund-b");
    await expectRefused(at, opened, [day, amount], [MESSAGES.openingTaken]);
  });

  it.each(["value", "sale-in-full"] as const)(
    "K16: %s on a day with another value",
    async (kind) => {
      const at = await world();
      await expectRefused(at, await open(at, kind), ["2030-01-31", "950"], [MESSAGES.dayTaken]);
    },
  );

  it("a refused form keeps the revision that was posted, also when an entry was added since, so the change is still seen", async () => {
    const at = await world();
    const opened = await open(at, "value");
    at.h.investments.documents = [...STORED, stored(value("A", "04-30", 1))];
    // `expectRefused` compares the hidden fields with those of the form as it was opened.
    const root = await expectRefused(at, opened, ["2030-04-30", "x"], [MESSAGES.amountUnread]);
    expect(opened.hidden.revision).toBe("8");
    await answerOf(at, () => send(at, { ...opened, root }, VALID.value), 409);
  });

  it("a form that was refused and then corrected is saved with its own id", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    const root = await expectRefused(at, opened, ["2030-06-01", "x"], [MESSAGES.amountUnread]);
    const bought = stored(movement(newIdOf(opened), "purchase", "A", "06-01", 50_000));
    await expectSaved(at, { ...opened, root }, ["2030-06-01", "500"], [bought]);
  });
});

// ---- W159 ----

describe("W159 a form that is not complete (step 4)", () => {
  it.each(["", "01", "-1", "1.0", " 8", "8 ", "1e1", "x", "1000000000"])(
    "the revision %j, in every form",
    async (revision) => {
      const at = await world();
      for (const kind of FORM_KINDS) {
        const opened = await open(at, kind);
        const sent = () => send(at, opened, VALID[kind], { revision });
        const { response } = await answerOf(at, sent, 422);
        const link = kind === "new-fund" ? TO_OVERVIEW : TO_FUND_A;
        expectTextPage(response, "Not saved", NOT_COMPLETE, link);
      }
    },
  );

  it.each(["", "fund-a", "a".repeat(31), "a".repeat(33), "A".repeat(32), "g".repeat(32)])(
    "the new id %j, in every form that has one",
    async (id) => {
      const at = await world();
      const withId = FORM_KINDS.filter((kind) => idField(kind) !== null);
      expect(withId).toHaveLength(5);
      for (const kind of withId) {
        const opened = await open(at, kind);
        const sent = () => send(at, opened, VALID[kind], { [idField(kind) ?? ""]: id });
        const { response } = await answerOf(at, sent, 422);
        const link = kind === "new-fund" ? TO_OVERVIEW : TO_FUND_A;
        expectTextPage(response, "Not saved", NOT_COMPLETE, link);
      }
    },
  );

  it("the revisions 0 and 999999999 have the right form: the first is saved, the second is ahead of the store", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    const ahead = () => send(at, opened, VALID.purchase, { revision: "999999999" });
    await answerOf(at, ahead, 409);
    await answerOf(at, () => send(at, opened, VALID.purchase, { revision: "9" }), 409);
    await answerOf(at, () => send(at, opened, VALID.purchase, { revision: "0" }), 303);
  });
});

describe("W159 the first step that holds gives the answer (K23)", () => {
  it("1 before 2, and 2 before 3", async () => {
    const at = await world();
    const gone = { ...(await open(at, "purchase")), path: formPath("purchase", "fund-d") };
    at.h.investments.documents = [{ version: 2 }];
    await answerOf(at, () => send(at, gone, ["", ""]), 500, "investments-error");
    at.h.investments.failure = { kind: "storage" };
    await answerOf(at, () => send(at, gone, ["", ""]), 500, "storage-error");
  });

  it("3 before 4, and 4 before 5", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    const none = { revision: "" };
    const gone = { ...opened, path: formPath("purchase", "fund-d") };
    await answerOf(at, () => send(at, gone, ["", ""], none), 404);
    const { response } = await answerOf(at, () => send(at, opened, ["", ""], none), 422);
    expectTextPage(response, "Not saved", NOT_COMPLETE, TO_FUND_A);
  });

  it("5 before 6: a field that cannot be read, next to one that breaks a rule, has the only message", async () => {
    const at = await world();
    const opened = await open(at, "purchase");
    await expectRefused(at, opened, ["2030-07-01", "x"], [MESSAGES.amountUnread]);
    await expectRefused(at, opened, ["2030-02-30", "0"], [MESSAGES.day]);
    // Within step 6 the amount is checked before today.
    await expectRefused(at, opened, ["2030-07-01", "0"], [MESSAGES.amountOfMovement]);
  });

  it("6 before 7: an entry after today that counts already is refused", async () => {
    const at = await world();
    at.h.investments.documents = [...STORED, stored(value("A", "07-01", 50_000))];
    const opened = await open(at, "value");
    await expectRefused(at, opened, ["2030-07-01", "500"], [MESSAGES.future]);
    at.h.today.day = "2030-07-01";
    await expectSavedAlready(at, opened, ["2030-07-01", "500"]);
  });

  it("7 before 8: an entry that counts already is as saved, also with a revision ahead of the store", async () => {
    const at = await world();
    const sent = async (amount: string) => {
      const opened = await open(at, "value");
      return send(at, opened, ["2030-01-31", amount], { revision: "9" });
    };
    expect((await sent("900")).status).toBe(303);
    expect((await sent("950")).status, "8 before 9").toBe(409);
    expect(at.h.investments.calls).not.toContain("add");
  });

  it("8 before 9: a value that was entered since gives 409, and one from before the form was opened 422", async () => {
    const at = await world();
    const opened = await open(at, "value");
    at.h.investments.documents = [...STORED, stored(value("A", "04-30", 1))];
    await answerOf(at, () => send(at, opened, VALID.value), 409);
    await expectRefused(at, await open(at, "value"), VALID.value, [MESSAGES.dayTaken]);
  });

  it("9 before 10: with an add that would fail, a day that has a value gives 422 and add is not called", async () => {
    const at = await world();
    at.h.investments.addFailure = { kind: "storage" };
    await expectRefused(at, await open(at, "value"), ["2030-01-31", "950"], [MESSAGES.dayTaken]);
  });
});

describe("W159 errors of the store", () => {
  it.each(ERROR_KINDS)(
    "list gives %s: 500, storage-error, the stated page, and no add",
    async (kind) => {
      const at = await world();
      for (const form of FORM_KINDS) {
        const opened = await open(at, form);
        at.h.investments.failure = { kind };
        const sent = () => send(at, opened, VALID[form]);
        const { response, added } = await answerOf(at, sent, 500, "storage-error");
        expect(added).toEqual([]);
        expectTextPage(response, "Error", "The investments are not available.", HOME);
        at.h.investments.failure = null;
      }
    },
  );

  it.each(ERROR_KINDS)(
    "add gives %s: 500, storage-error, the stated page, and nothing stored",
    async (kind) => {
      const at = await world();
      at.h.investments.addFailure = { kind };
      for (const form of FORM_KINDS) {
        const opened = await open(at, form);
        const sent = () => send(at, opened, VALID[form]);
        const { response, added } = await answerOf(at, sent, 500, "storage-error");
        expect(added).toHaveLength(1);
        expectTextPage(response, "Error", NOT_STORED, TO_OVERVIEW);
      }
      // As the page says, the same form can be sent again.
      const opened = await open(at, "purchase");
      await answerOf(at, () => send(at, opened, VALID.purchase), 500, "storage-error");
      at.h.investments.addFailure = null;
      await answerOf(at, () => send(at, opened, VALID.purchase), 303);
    },
  );

  it("stored-invalid: 500, investments-error, the stated page, and no add", async () => {
    const at = await world();
    const opened = await open(at, "payout");
    at.h.investments.documents = [...STORED, { version: 2 }];
    const sent = () => send(at, opened, VALID.payout);
    const { response, added } = await answerOf(at, sent, 500, "investments-error");
    expect(added).toEqual([]);
    const text =
      "The stored investment entries cannot be used, so no figure is shown. Nothing was changed.";
    expectTextPage(response, "Error", text, HOME);
  });

  it.each(["list", "add"] as const)(
    "an exception from %s: 500 and internal-error",
    async (from) => {
      const at = await world();
      const opened = await open(at, "payout");
      const error = new RangeError("synthetic exception text");
      at.h.investments[from === "list" ? "failure" : "addFailure"] = error;
      const sent = () => send(at, opened, VALID.payout);
      const { response } = await answerOf(at, sent, 500, "internal-error");
      expect(response.body).not.toContain("synthetic exception text");
    },
  );
});
