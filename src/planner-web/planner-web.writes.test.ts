// T031 planner-web: scenario operations (src/planner-web/SPEC.md § Routes; criteria W11, W12, W14, W15,
// W28 and W29). Stored documents are compared with the planner's own serialiseScenario.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { control, controlNames, formTo, links, parsePage } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  baselineFails,
  CHANGE_KINDS,
  CHANGE_POSTS,
  type ChangeKind,
  type Fields,
  get,
  type Harness,
  type HarnessOver,
  header,
  page,
  post,
  postRoutes,
  scenario,
  SCN,
  SCN_2,
  SCN_MISSING,
  seed,
  type Session,
  signedIn,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { changeA, m, nok } from "../../tests/helpers/planner.js";
import { type Change, serialiseScenario } from "../planner/index.js";

const NEW_ID = /^scn-[0-9a-f]{16}$/;

/** A session on a handler that stores `SCN` at revision 1 with these changes. */
async function withScenario(
  changes: readonly Change[] = [],
  over: HarnessOver = {},
): Promise<{ h: Harness; s: Session }> {
  const { h, s } = await signedIn(over);
  seed(h, { changes });
  return { h, s };
}

async function expectRedirect(response: ReturnType<typeof post>, location: string): Promise<void> {
  const done = await response;
  expect(done.status).toBe(303);
  expect(header(done, "location")).toBe(location);
}

describe("W11 create, rename, duplicate and delete", () => {
  it("create saves a new id with the name, no changes and empty edits", async () => {
    const { h, s } = await signedIn();
    h.nextIds.push("00aa11bb22cc33dd");
    const id = "scn-00aa11bb22cc33dd";
    await expectRedirect(post(h, "/scenarios", { name: "Example" }, s), at(id));
    const document = serialiseScenario(scenario({ id }));
    expect(h.repo.writes).toEqual([{ op: "create", id, document }]);
    expect(h.repo.stored(id)).toEqual({ id, revision: 1, document });
  });

  it("rename updates the name only, and trims it", async () => {
    const { h, s } = await withScenario(TWO_COSTS);
    const fields = { name: "  New name ", revision: "1" };
    await expectRedirect(post(h, at(SCN, "/rename"), fields, s), at(SCN));
    const document = serialiseScenario(scenario({ name: "New name", changes: TWO_COSTS }));
    expect(h.repo.writes).toEqual([{ op: "update", id: SCN, revision: 1, document }]);
  });

  it("duplicate creates a new id with the same changes and edits, and needs no revision", async () => {
    const { h, s } = await signedIn();
    const source = seed(h, { changes: TWO_COSTS, edits: { savings: m(5) } }, 7);
    h.nextIds.push("00aa11bb22cc33dd");
    const id = "scn-00aa11bb22cc33dd";
    await expectRedirect(post(h, at(SCN, "/duplicate"), { name: " Copy " }, s), at(id));
    const document = serialiseScenario({ ...source, id, name: "Copy" });
    expect(h.repo.writes).toEqual([{ op: "create", id, document }]);
    expect(h.repo.stored(SCN)).toMatchObject({ revision: 7 });
  });

  it("delete goes through its confirmation page, which carries the revision", async () => {
    const { h, s } = await signedIn();
    seed(h, {}, 4);
    const form = formTo(await page(h, at(SCN, "/delete"), s), at(SCN, "/delete"));
    expect(form.method).toBe("post");
    expect(controlNames(form)).toEqual(["csrf", "revision"]);
    const { value: revision } = control(form, "revision");
    expect(revision).toBe("4");
    expect(h.repo.writes).toEqual([]);
    await expectRedirect(post(h, at(SCN, "/delete"), { revision }, s), "/");
    expect(h.repo.writes).toEqual([{ op: "remove", id: SCN, revision: 4 }]);
    expect(h.repo.all()).toEqual([]);
  });
});

describe("W11, W28 each change kind is added from its form", () => {
  it.each(CHANGE_KINDS)(
    "%s: the form has exactly the fields of the table, and saves the change",
    async (kind) => {
      const { h, s } = await withScenario();
      const { fields, change } = CHANGE_POSTS[kind];
      const form = formTo(
        await page(h, at(SCN, `/changes/new?kind=${kind}`), s),
        at(SCN, "/changes"),
      );
      expect(form.method).toBe("post");
      expect(controlNames(form)).toEqual(
        ["csrf", "kind", "revision", ...Object.keys(fields)].sort(),
      );
      expect(control(form, "kind").value).toBe(kind);
      expect(control(form, "revision").value).toBe("1");

      const posted = { kind, revision: "1", ...fields };
      await expectRedirect(post(h, at(SCN, "/changes"), posted, s), at(SCN));
      const document = serialiseScenario(scenario({ changes: [change] }));
      expect(h.repo.writes).toEqual([{ op: "update", id: SCN, revision: 1, document }]);
    },
  );

  it("a change is appended after the current ones and keeps the edits", async () => {
    const { h, s } = await signedIn();
    const edits = { savings: m(5), categories: { "cat-food": m(7) } };
    seed(h, { changes: TWO_COSTS, edits });
    const posted = { kind: "remove-debt", target: "debt-001", revision: "1" };
    await expectRedirect(post(h, at(SCN, "/changes"), posted, s), at(SCN));
    expect(h.repo.stored(SCN).document).toEqual(
      serialiseScenario(
        scenario({ changes: [...TWO_COSTS, { kind: "remove-debt", debtId: "debt-001" }], edits }),
      ),
    );
  });

  const add = async (
    kind: ChangeKind,
    fields: Fields,
    changes: readonly Change[] = [],
    over: HarnessOver = {},
  ): Promise<unknown> => {
    const { h, s } = await withScenario(changes, over);
    const posted = { kind, revision: "1", ...CHANGE_POSTS[kind].fields, ...fields };
    await expectRedirect(post(h, at(SCN, "/changes"), posted, s), at(SCN));
    const stored = h.repo.stored(SCN).document as { changes: unknown[] };
    return stored.changes.at(-1);
  };

  it("other ways to fill in add-loan: no property value, other secured debt, annuity, spaces", async () => {
    expect(
      await add("add-loan", {
        label: "  home  ",
        rate: " 4,75 ",
        amortisation: "annuity",
        term_months: " 0300 ",
        fee: "50,5",
        property_value: "",
        other_secured_debt: "100 000",
      }),
    ).toMatchObject({
      label: "home",
      rate: "4.75",
      amortisation: "annuity",
      term_months: 300,
      fee_per_payment_ore: 5_050,
      property_value_ore: null,
      other_secured_debt_ore: 10_000_000,
    });
  });

  it("a property value of 0 is 0, not null", async () => {
    expect(await add("add-loan", { property_value: "0" })).toMatchObject({ property_value_ore: 0 });
  });

  it("a table card: the table number is trimmed, and whether it exists is not checked", async () => {
    const card = { card_method: "table", table_number: " 0000 ", card_percent: "" };
    expect(await add("add-income", card)).toMatchObject({
      card: { method: "table", table_number: "0000" },
    });
  });

  it("a bad value in the card field that card_method does not choose is ignored", async () => {
    const table = { card_method: "table", table_number: "9001", card_percent: "-zq" };
    expect(await add("add-income", table)).toMatchObject({ card: { method: "table" } });
    const percent = { card_method: "percent", table_number: "   ", card_percent: "0" };
    expect(await add("add-income", percent)).toMatchObject({ card: { percent: "0" } });
    expect(await add("add-income", { card_percent: "100" })).toMatchObject({
      card: { percent: "100" },
    });
  });

  it("a label of exactly 100 code units after trimming passes", async () => {
    const label = "\u{1f600}".repeat(50);
    expect(await add("add-fixed-cost", { label: ` ${label} ` })).toMatchObject({ label });
  });

  it("fields that the kind does not know are ignored", async () => {
    expect(await add("remove-debt", { label: "", rate: "zq" })).toEqual({
      kind: "remove-debt",
      debt_id: "debt-001",
    });
  });

  it("set-borrower with target new makes a new borrower, also if the baseline has a borrower called new", async () => {
    const baseline = setAt(
      structuredClone(baselineDocumentB()) as Parameters<typeof setAt>[0],
      "borrowers[0].id",
      "new",
    );
    for (const over of [{}, { baseline }])
      expect(await add("set-borrower", { target: "new" }, [], over)).toMatchObject({
        id: "new-borrower-1",
      });
  });

  it("ids are new-<kind>-<k> with the smallest k that neither the baseline's collection nor a change uses", async () => {
    const loan = (id: string) => changeA({ id });
    const removed = { kind: "remove-debt", debtId: "new-loan-1" } as const;
    expect(await add("add-loan", {}, [loan("new-loan-1")])).toMatchObject({ id: "new-loan-2" });
    expect(await add("add-loan", {}, [loan("new-loan-2")]), "a gap").toMatchObject({
      id: "new-loan-1",
    });
    expect(await add("add-loan", {}, [loan("new-loan-1"), removed]), "removed").toMatchObject({
      id: "new-loan-2",
    });
    expect(await add("add-fixed-cost", {}, TWO_COSTS)).toMatchObject({ id: "new-cost-3" });

    for (const [kind, path, id] of [
      ["add-loan", "debts[0].id", "new-loan"],
      ["add-income", "incomes[0].id", "new-income"],
      ["add-fixed-cost", "fixed_costs[0].id", "new-cost"],
      ["set-borrower", "borrowers[0].id", "new-borrower"],
    ] as const) {
      const document = baselineDocumentB() as Parameters<typeof setAt>[0];
      const baseline = setAt(document, path, `${id}-1`);
      const fields = kind === "set-borrower" ? { target: "new" } : {};
      expect(await add(kind, fields, [], { baseline }), kind).toMatchObject({ id: `${id}-2` });
    }
  });

  it("the forms offer only targets in the plan after the current changes, in plan order", async () => {
    const { h, s } = await withScenario([
      changeA({ id: "new-loan-1" }),
      { kind: "remove-debt", debtId: "debt-001" },
      { kind: "add-fixed-cost", id: "new-cost-1", label: "new", monthly: m(1) },
      { kind: "remove-fixed-cost", fixedCostId: "fc-housing" },
      { kind: "set-borrower", id: "new-borrower-1", grossYearlyIncome: m(1), otherDebt: m(0) },
      { kind: "remove-borrower", borrowerId: "b1" },
    ]);
    for (const [kind, targets] of [
      ["set-rate", ["new-loan-1"]],
      ["remove-debt", ["new-loan-1"]],
      ["remove-income", ["inc-001"]],
      ["set-fixed-cost", ["fc-insurance", "new-cost-1"]],
      ["remove-fixed-cost", ["fc-insurance", "new-cost-1"]],
      ["remove-borrower", ["b2", "new-borrower-1"]],
      ["set-borrower", ["b2", "new-borrower-1"]],
    ] as const) {
      const form = formTo(
        await page(h, at(SCN, `/changes/new?kind=${kind}`), s),
        at(SCN, "/changes"),
      );
      const choices = control(form, "target").choices ?? [];
      const offered = choices.filter((c) => c !== "" && (c !== "new" || kind !== "set-borrower"));
      expect(offered, kind).toEqual(targets);
      if (kind === "set-borrower") expect(choices).toContain("new");
    }
  });

  it.each(["zq", "", "ADD-LOAN"])("the form for the unknown kind %j is 404", async (kind) => {
    const { h, s } = await withScenario();
    expect((await get(h, at(SCN, `/changes/new?kind=${kind}`), s)).status).toBe(404);
    expect((await get(h, at(SCN, "/changes/new"), s)).status).toBe(404);
  });
});

describe("W11 deleting and moving changes", () => {
  const [A, B, C] = [
    ...TWO_COSTS,
    { kind: "set-fixed-cost", fixedCostId: "fc-housing", monthly: nok(1) } as const,
  ] as [Change, Change, Change];

  it.each<[string, Fields, readonly Change[]]>([
    ["/changes/0/delete", {}, [B, C]],
    ["/changes/1/delete", {}, [A, C]],
    ["/changes/2/delete", {}, [A, B]],
    ["/changes/0/move", { direction: "down" }, [B, A, C]],
    ["/changes/1/move", { direction: "down" }, [A, C, B]],
    ["/changes/1/move", { direction: "up" }, [B, A, C]],
    ["/changes/2/move", { direction: "up" }, [A, C, B]],
  ])("%s %j", async (rest, fields, changes) => {
    const { h, s } = await withScenario([A, B, C]);
    await expectRedirect(post(h, at(SCN, rest), { ...fields, revision: "1" }, s), at(SCN));
    const document = serialiseScenario(scenario({ changes }));
    expect(h.repo.writes).toEqual([{ op: "update", id: SCN, revision: 1, document }]);
  });
});

describe("W12 revisions", () => {
  const existing = postRoutes(SCN).filter(([name]) => name !== "create" && name !== "duplicate");

  it.each(existing)(
    "%s with a stale revision gives 409, a reload link and no write",
    async (route, target, fields) => {
      const { h, s } = await signedIn();
      seed(h, { changes: TWO_COSTS }, 3);
      const before = h.repo.all();
      for (const revision of ["2", "4"]) {
        const response = await post(h, target, { ...fields, revision }, s);
        expect(response.status, revision).toBe(409);
        expect(links(parsePage(response.body))).toContain(at(SCN));
        expect(h.logs.at(-1)).toEqual({ method: "POST", route, status: 409, event: null });
      }
      expect(h.repo.writes).toEqual([]);
      expect(h.repo.all()).toEqual(before);
    },
  );

  it.each(existing)(
    "%s with a missing or non-integer revision gives 422 and no write",
    async (_route, target, fields) => {
      const { h, s } = await signedIn();
      seed(h, { changes: TWO_COSTS });
      for (const revision of ["", "zq", "0", "-1", "1.5", "1,0", "NaN", "Infinity"])
        expect((await post(h, target, { ...fields, revision }, s)).status, revision).toBe(422);
      const rest = Object.entries(fields).filter(([name]) => name !== "revision");
      expect((await post(h, target, Object.fromEntries(rest), s)).status, "no field").toBe(422);
      expect(h.repo.writes).toEqual([]);
    },
  );

  it.each(existing.filter(([name]) => name !== "delete"))(
    "%s leaves the stored revision one higher",
    async (_route, target, fields) => {
      const { h, s } = await signedIn();
      seed(h, { changes: TWO_COSTS }, 41);
      expect((await post(h, target, { ...fields, revision: "41" }, s)).status).toBe(303);
      expect(h.repo.stored(SCN).revision).toBe(42);
    },
  );

  it.each(existing)(
    "%s: a conflict or a missing record in the repository call itself gives 409 or 404",
    async (_route, target, fields) => {
      const { h, s } = await signedIn();
      seed(h, { changes: TWO_COSTS });
      for (const [kind, status] of [
        ["revision-conflict", 409],
        ["not-found", 404],
      ] as const) {
        h.repo.failures.update = { kind };
        h.repo.failures.remove = { kind };
        expect((await post(h, target, fields, s)).status).toBe(status);
        expect(h.logs.at(-1)).toMatchObject({ status, event: null });
      }
    },
  );
});

describe("W14 the edits form", () => {
  const save = async (fields: Fields, edits: Parameters<typeof seed>[1] = {}): Promise<unknown> => {
    const { h, s } = await signedIn();
    seed(h, { changes: TWO_COSTS, ...edits });
    await expectRedirect(post(h, at(SCN, "/edits"), { revision: "1", ...fields }, s), at(SCN));
    const { changes, edits: stored } = h.repo.stored(SCN).document as Record<string, unknown>;
    expect(changes).toEqual(
      (serialiseScenario(scenario({ changes: TWO_COSTS })) as { changes: unknown }).changes,
    );
    return stored;
  };

  it("filled fields are locked, with 0 as a value too, and empty ones are not", async () => {
    const fields = { savings: "6 000", "category.cat-food": "10000", "category.cat-other": "0" };
    expect(await save({ ...fields, "category.cat-transport": "" })).toEqual({
      savings_ore: 600_000,
      categories: { "cat-food": 1_000_000, "cat-other": 0 },
    });
  });

  it("savings alone, and a category alone, leave out the other key", async () => {
    expect(await save({ savings: "1" })).toEqual({ savings_ore: 100 });
    expect(await save({ "category.cat-food": "1" })).toEqual({ categories: { "cat-food": 100 } });
  });

  it("the form replaces the edits: an emptied or absent field is unlocked; nothing locked is {}", async () => {
    const edits = { savings: m(5), categories: { "cat-food": m(7), "cat-other": m(9) } };
    const fields = { savings: "", "category.cat-food": "", "category.cat-other": "2" };
    expect(await save(fields, { edits })).toEqual({ categories: { "cat-other": 200 } });
    expect(await save({}, { edits })).toEqual({});
  });

  it("only current categories are read, and edits of categories that are gone are dropped", async () => {
    const edits = { categories: { "cat-gone": m(7), "cat-food": m(7) } };
    const fields = {
      "category.cat-food": "3",
      "category.cat-gone": "4",
      "category.zq": "not read",
      "category.": "not read",
    };
    expect(await save(fields, { edits })).toEqual({ categories: { "cat-food": 300 } });
  });
});

describe("W15 new ids and storage errors", () => {
  const IDS = ["00000000000000a1", "00000000000000a2", "00000000000000a3", "00000000000000a4"];
  const taken = (h: Harness, count: number): void => {
    h.nextIds.push(...IDS);
    for (const hex of IDS.slice(0, count)) seed(h, { id: `scn-${hex}`, name: "Taken" });
  };
  const ROUTES = [
    ["create", "/scenarios"],
    ["duplicate", at(SCN, "/duplicate")],
  ] as const;

  it.each(ROUTES)(
    "%s draws a new id while the id is taken, three tries in all",
    async (_route, target) => {
      for (const used of [1, 2]) {
        const { h, s } = await withScenario();
        taken(h, used);
        await expectRedirect(post(h, target, { name: "New" }, s), at(`scn-${IDS[used] ?? ""}`));
        expect(h.repo.writes.map((w) => w.id)).toEqual(
          IDS.slice(0, used + 1).map((hex) => `scn-${hex}`),
        );
        expect(h.repo.stored(`scn-${IDS[used] ?? ""}`).document).toMatchObject({
          id: `scn-${IDS[used] ?? ""}`,
          name: "New",
        });
      }
    },
  );

  it.each(ROUTES)(
    "%s gives 500 and internal-error after three taken ids",
    async (route, target) => {
      const { h, s } = await withScenario();
      taken(h, 4);
      const before = h.repo.all();
      expect((await post(h, target, { name: "New" }, s)).status).toBe(500);
      expect(h.logs.at(-1)).toEqual({
        method: "POST",
        route,
        status: 500,
        event: "internal-error",
      });
      expect(h.repo.writes).toHaveLength(3);
      expect(h.repo.all()).toEqual(before);
    },
  );

  it("without a scripted id, new ids are the hex of 8 random bytes", async () => {
    const { h, s } = await signedIn();
    const response = await post(h, "/scenarios", { name: "Example" }, s);
    const id = (header(response, "location") ?? "").replace("/scenarios/", "");
    expect(id).toMatch(NEW_ID);
    const drawn = h.draws.filter((d) => d.length === 8).map((d) => Buffer.from(d).toString("hex"));
    expect(drawn).toEqual([id.slice("scn-".length)]);
  });

  it.each(postRoutes(SCN))(
    "%s: a storage error of its write gives 500 and storage-error",
    async (route, target, fields) => {
      const { h, s } = await withScenario(TWO_COSTS);
      for (const op of ["create", "update", "remove"] as const)
        h.repo.failures[op] = { kind: "storage" };
      expect((await post(h, target, fields, s)).status).toBe(500);
      expect(h.logs.at(-1)).toEqual({ method: "POST", route, status: 500, event: "storage-error" });
    },
  );

  it("a storage error while reading gives 500 and storage-error, for the list and a scenario", async () => {
    const { h, s } = await withScenario();
    h.repo.failures.list = { kind: "storage" };
    h.repo.failures.get = { kind: "storage" };
    for (const target of [
      "/",
      at(SCN),
      at(SCN, "/delete"),
      at(SCN, "/changes/new?kind=add-loan"),
    ]) {
      expect((await get(h, target, s)).status, target).toBe(500);
      expect(h.logs.at(-1), target).toMatchObject({ status: 500, event: "storage-error" });
    }
  });
});

describe("W29 the checks on an existing scenario run in the stated order", () => {
  const existing = postRoutes(SCN_MISSING).filter(([name]) => name !== "create");

  it.each(existing)(
    "%s: an unknown id with a bad revision and bad fields gives 404",
    async (_route, target) => {
      const { h, s } = await signedIn();
      expect((await post(h, target, { revision: "zq" }, s)).status).toBe(404);
      expect((await post(h, target, {}, s)).status).toBe(404);
      expect(h.repo.writes).toEqual([]);
    },
  );

  it.each([
    at(SCN_MISSING),
    at(SCN_MISSING, "/delete"),
    at(SCN_MISSING, "/changes/new?kind=add-loan"),
  ])("GET %s gives 404", async (target) => {
    const { h, s } = await signedIn();
    expect((await get(h, target, s)).status).toBe(404);
  });

  it("a stale revision with a bad field gives 409; a malformed revision gives 422", async () => {
    const { h, s } = await withScenario(TWO_COSTS);
    for (const [rest, fields] of [
      ["/rename", { name: "" }],
      ["/changes", { kind: "zq" }],
      ["/changes", { kind: "set-rate", target: "zq", rate: "zq" }],
      ["/changes/0/move", { direction: "zq" }],
      ["/changes/9/delete", {}],
      ["/edits", { savings: "zq" }],
    ] as const) {
      const send = async (revision: string) =>
        (await post(h, at(SCN, rest), { ...fields, revision }, s)).status;
      expect(await send("8"), rest).toBe(409);
      expect(await send("zq"), rest).toBe(422);
      expect(await send("1"), rest).toBe(422);
    }
    expect(h.repo.writes).toEqual([]);
  });

  it("a stale revision comes before an unreadable document and before a missing baseline", async () => {
    const { h, s } = await withScenario(TWO_COSTS);
    h.repo.seed(SCN_2, { unreadable: true }, 2);
    const stale = { name: "x", revision: "1" };
    expect((await post(h, at(SCN_2, "/rename"), stale, s)).status).toBe(409);
    baselineFails(h, "missing");
    const reads = h.baseline.reads;
    expect((await post(h, at(SCN, "/edits"), { revision: "9" }, s)).status).toBe(409);
    expect(h.baseline.reads).toBe(reads);
  });
});
