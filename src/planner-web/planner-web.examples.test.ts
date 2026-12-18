// T031 planner-web: the request examples X1–X30 of src/planner-web/SPEC.md § Synthetic examples
// (criterion W24), with X31 and X32 from T043, which also amended X9. Settings, clock and random bytes are in tests/helpers/planner-web.ts; the baseline is
// fixtures/planner-web/baseline-b.json. The formatting examples are in planner-web.formatting.test.ts.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { control, elements, formTo, parsePage, readableText } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineFails,
  cellElements,
  cells,
  type Fields,
  get,
  type Harness,
  header,
  HOST,
  IDLE_MS,
  lockedFood,
  MAX_BODY_BYTES,
  NBSP,
  page,
  pendingLogin,
  post,
  request,
  SCN,
  seed,
  type Session,
  setUp,
  signedIn,
  SETTINGS,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addFixedCost, changeA, m, setRate } from "../../tests/helpers/planner.js";
import { serialiseScenario } from "../planner/index.js";

const ORIGIN = `http://${HOST}`;
const X8: Fields = {
  kind: "add-loan",
  label: "home",
  principal: "600 000",
  rate: "0",
  amortisation: "serial",
  term_months: "300",
  fee: "0",
  property_value: "750 000",
  other_secured_debt: "",
  revision: "1",
};
/** The changes of the stored scenario, as JSON. */
const storedChanges = (h: Harness): unknown =>
  (h.repo.stored(SCN).document as { changes: unknown }).changes;
const asChanges = (...changes: Parameters<typeof serialiseScenario>[0]["changes"]): unknown =>
  (serialiseScenario({ id: SCN, name: "x", changes, edits: {} }) as { changes: unknown }).changes;

/** A session and a stored scenario after X8's request. */
async function afterX8(): Promise<{ h: Harness; s: Session }> {
  const { h, s } = await signedIn();
  seed(h);
  expect((await post(h, at(SCN, "/changes"), X8, s)).status).toBe(303);
  return { h, s };
}
/** A session and X17's scenario. */
async function withX17(): Promise<{ h: Harness; s: Session }> {
  const { h, s } = await signedIn();
  seed(h, { changes: [setRate("debt-999", "5")] });
  return { h, s };
}

describe("W24 examples: access and requests", () => {
  it("the settings of the examples", () => {
    expect(SETTINGS).toEqual({
      port: 8790,
      allowedHosts: ["planner.example"],
      sessionIdleMinutes: 30,
      cookieSecure: false,
    });
  });

  it("X1 GET / with Host attacker.example", async () => {
    const h = setUp();
    const response = await get(h, "/", null, { host: "attacker.example" });
    expect(response.status).toBe(421);
    expect(header(response, "set-cookie")).toBeNull();
    expect(h.logs.at(-1)?.event).toBe("host-refused");
  });

  it("X2 GET / with Host PLANNER.EXAMPLE and no cookie", async () => {
    const h = setUp();
    expect((await get(h, "/", null, { host: "PLANNER.EXAMPLE" })).status).toBe(401);
    expect(h.logs.at(-1)?.route).toBe("list");
  });

  it("X3 and X4 the access link works once", async () => {
    const h = setUp();
    const link = pendingLogin(h);
    const first = await get(h, link);
    expect(first.status).toBe(303);
    expect(header(first, "location")).toBe("/");
    expect(header(first, "set-cookie")).toMatch(/^planner_session=/);
    expect(h.announced).toHaveLength(2);
    expect(pendingLogin(h)).not.toBe(link);
    expect((await get(h, link)).status).toBe(401);
    expect(h.logs.at(-1)?.event).toBe("login-refused");
  });

  it("X5 and X6 create without and with the csrf token", async () => {
    const { h, s } = await signedIn();
    const refused = await post(h, "/scenarios", { name: "Example" }, { ...s, csrf: "" });
    expect(refused.status).toBe(403);
    expect(h.logs.at(-1)?.event).toBe("csrf-refused");
    expect(h.repo.writes).toEqual([]);
    const created = await post(h, "/scenarios", { name: "Example" }, s);
    expect(created.status).toBe(303);
    expect(header(created, "location")).toMatch(/^\/scenarios\/scn-[0-9a-f]{16}$/);
    const [record] = h.repo.all();
    expect(header(created, "location")).toBe(`/scenarios/${record?.id ?? ""}`);
    expect(record).toMatchObject({
      revision: 1,
      document: { version: 1, name: "Example", changes: [], edits: {} },
    });
  });

  it("X7 GET / at the idle limit, then 1 ms past it", async () => {
    const { h, s } = await signedIn();
    h.clock.now += IDLE_MS;
    expect((await get(h, "/", s)).status).toBe(200);
    h.clock.now += IDLE_MS + 1;
    expect((await get(h, "/", s)).status).toBe(401);
    expect(h.logs.at(-1)?.event).toBe("session-expired");
  });

  it("X13 a post of 65 537 bytes", async () => {
    const { h, s } = await signedIn();
    const headers = { "content-type": "application/x-www-form-urlencoded" };
    const body = new Uint8Array(65_537).fill(97);
    expect(body.length).toBe(MAX_BODY_BYTES + 1);
    expect((await h.web.handle(request("POST", "/scenarios", s, headers, body))).status).toBe(413);
  });

  it("X14, X20 and X21 the origin of a post", async () => {
    const { h, s } = await signedIn();
    const send = async (headers: Record<string, string>) =>
      (await post(h, "/scenarios", { name: "Example" }, s, headers)).status;
    expect(await send({ origin: "https://other.example" })).toBe(403);
    expect(await send({ origin: "null", "sec-fetch-site": "same-origin" })).toBe(403);
    expect(h.logs.at(-1)?.event).toBe("csrf-refused");
    expect(h.repo.writes).toEqual([]);
    expect(await send({ origin: ORIGIN, "sec-fetch-site": "same-origin" })).toBe(303);
  });

  it("X18 DELETE /", async () => {
    const { h, s } = await signedIn();
    const response = await h.web.handle(request("DELETE", "/", s));
    expect(response.status).toBe(405);
    expect(header(response, "allow")).toBe("GET");
  });

  it("X19 PUT on a scenario's delete path", async () => {
    const { h, s } = await signedIn();
    const response = await h.web.handle(request("PUT", at(SCN, "/delete"), s));
    expect(response.status).toBe(405);
    expect(header(response, "allow")).toBe("GET, POST");
    expect(h.logs.at(-1)).toMatchObject({ route: "delete-confirm", method: "OTHER" });
  });
});

describe("W24 examples: building and comparing a scenario", () => {
  it("X8 change-add stores the planner's change A as new-loan-1", async () => {
    const { h } = await afterX8();
    expect(storedChanges(h)).toEqual(asChanges(changeA({ id: "new-loan-1" })));
  });

  it("X9 the compare page after X8", async () => {
    const { h, s } = await afterX8();
    const root = await page(h, at(SCN), s);
    expect(cells(root)).toMatchObject({
      "scenario.budget.categories.cat-food.amount": `12${NBSP}600,00${NBSP}kr`,
      // Amended by T043: signed differences, and one for available.
      "difference.debtCostsTotal": `+2${NBSP}000,00${NBSP}kr`,
      "difference.available": `-2${NBSP}000,00${NBSP}kr`,
      "difference.netIncome": "No change",
    });
    expect(readableText(root)).toContain("Estimates for planning, not financial advice.");
  });

  it("X31 food locked at 10 000,50: øre in the store, the tables and the input, whole kroner in the overview", async () => {
    const { h, s } = await afterX8();
    const fields = {
      savings: "",
      "category.cat-food": "10000,50",
      "category.cat-transport": "",
      "category.cat-other": "",
      revision: "2",
    };
    expect((await post(h, at(SCN, "/edits"), fields, s)).status).toBe(303);
    expect((h.repo.stored(SCN).document as { edits: unknown }).edits).toEqual(
      (
        serialiseScenario({ id: SCN, name: "x", changes: [], edits: lockedFood(1_000_050) }) as {
          edits: unknown;
        }
      ).edits,
    );
    const root = await page(h, at(SCN), s);
    expect(cells(root)).toMatchObject({
      "scenario.budget.categories.cat-food.amount": `10${NBSP}000,50${NBSP}kr`,
      "difference.categories.cat-food.amount": `-3${NBSP}799,50${NBSP}kr`,
    });
    const form = formTo(root, at(SCN, "/edits"));
    expect(control(form, "category.cat-food").value).toBe(`10${NBSP}000,50`);
    expect(readableText(form.element)).toContain(`10${NBSP}001${NBSP}kr`);
  });

  it("X32 every difference of X6's scenario is No change", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const shown = cells(await page(h, at(SCN), s));
    const differences = Object.entries(shown).filter(([path]) => path.startsWith("difference."));
    expect(Object.fromEntries(differences)).toEqual({
      "difference.netIncome": "No change",
      "difference.fixedCostsTotal": "No change",
      "difference.debtCostsTotal": "No change",
      "difference.firstYearInterestTotal": "No change",
      "difference.available": "No change",
      "difference.savings": "No change",
      "difference.categories.cat-food.amount": "No change",
      "difference.categories.cat-transport.amount": "No change",
      "difference.categories.cat-other.amount": "No change",
      "difference.unallocated": "No change",
      "difference.shortfall": "No change",
    });
  });

  it("X10 food locked at 10 000", async () => {
    const { h, s } = await afterX8();
    const fields = {
      savings: "",
      "category.cat-food": "10000",
      "category.cat-transport": "",
      "category.cat-other": "",
      revision: "2",
    };
    expect((await post(h, at(SCN, "/edits"), fields, s)).status).toBe(303);
    const root = await page(h, at(SCN), s);
    expect(cells(root)).toMatchObject({
      "scenario.budget.categories.cat-food.amount": `10${NBSP}000,00${NBSP}kr`,
      "scenario.budget.categories.cat-transport.amount": `5${NBSP}500,00${NBSP}kr`,
    });
    const edited = elements(root).filter((e) => e.attrs.has("data-edited"));
    expect(edited.map((e) => [e.attrs.get("data-value"), e.attrs.get("data-edited")])).toEqual([
      ["scenario.budget.categories.cat-food.amount", "true"],
    ]);
  });

  it("X11 two renames with revision 2", async () => {
    const { h, s } = await signedIn();
    seed(h, {}, 2);
    const rename = async (name: string) =>
      (await post(h, at(SCN, "/rename"), { name, revision: "2" }, s)).status;
    expect([await rename("First"), await rename("Second")]).toEqual([303, 409]);
    expect(h.repo.stored(SCN)).toMatchObject({ revision: 3, document: { name: "First" } });
  });

  it("X12 a name with a script element", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const fields = { name: "<script>x</script>", revision: "1" };
    expect((await post(h, at(SCN, "/rename"), fields, s)).status).toBe(303);
    const { body } = await get(h, "/", s);
    expect(body).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(body).not.toContain("<script");
  });

  it("X15 moving the first change up", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [addFixedCost(m(1), "new-cost-1"), addFixedCost(m(2), "new-cost-2")] });
    const fields = { direction: "up", revision: "1" };
    expect((await post(h, at(SCN, "/changes/0/move"), fields, s)).status).toBe(422);
    expect(h.repo.writes).toEqual([]);
  });

  it("X25 add-income with a percent card", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const fields = {
      kind: "add-income",
      label: "new job",
      gross_monthly: "50 000",
      card_method: "percent",
      card_percent: "30",
      table_number: "",
      revision: "1",
    };
    expect((await post(h, at(SCN, "/changes"), fields, s)).status).toBe(303);
    expect(storedChanges(h)).toEqual([
      {
        kind: "add-income",
        id: "new-income-1",
        label: "new job",
        gross_monthly_ore: 5_000_000,
        card: { method: "percent", percent: "30" },
      },
    ]);
  });

  it("X26 set-borrower for a new borrower", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const fields = {
      kind: "set-borrower",
      target: "new",
      gross_yearly: "400 000",
      other_debt: "0",
      revision: "1",
    };
    expect((await post(h, at(SCN, "/changes"), fields, s)).status).toBe(303);
    expect(storedChanges(h)).toEqual([
      {
        kind: "set-borrower",
        id: "new-borrower-1",
        gross_yearly_ore: 40_000_000,
        other_debt_ore: 0,
      },
    ]);
  });

  it("X27 a negative rate", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const fields = { kind: "set-rate", target: "debt-001", rate: "-1", revision: "1" };
    const response = await post(h, at(SCN, "/changes"), fields, s);
    expect(response.status).toBe(422);
    const form = formTo(parsePage(response.body), at(SCN, "/changes"));
    expect(control(form, "rate").value).toBe("-1");
    expect(h.repo.writes).toEqual([]);
  });

  it("X29 the loan-to-value check exists on the scenario side only", async () => {
    const { h, s } = await afterX8();
    const shown = cells(await page(h, at(SCN), s));
    const path = "lending.loan-to-value.new-loan-1.actual";
    expect(shown[`scenario.${path}`]).toBe(`600${NBSP}000,00${NBSP}kr`);
    expect(shown).not.toHaveProperty([`baseline.${path}`]);
  });

  it("X30 edits with every field empty", async () => {
    const { h, s } = await signedIn();
    seed(h, { edits: { savings: m(1), categories: { "cat-food": m(2) } } });
    const names = ["savings", "category.cat-food", "category.cat-transport", "category.cat-other"];
    const fields = { ...Object.fromEntries(names.map((name) => [name, ""])), revision: "1" };
    expect((await post(h, at(SCN, "/edits"), fields, s)).status).toBe(303);
    expect(h.repo.stored(SCN).document).toMatchObject({ edits: {} });
    expect((h.repo.stored(SCN).document as { edits: unknown }).edits).toEqual({});
  });
});

describe("W24 examples: errors and repairs", () => {
  it("X16 a missing baseline on the list and show pages", async () => {
    const { h, s } = await signedIn();
    seed(h);
    baselineFails(h, "missing");
    expect(readableText(await page(h, "/", s))).toContain("Baseline file not found");
    const show = await page(h, at(SCN), s);
    expect(readableText(show)).toContain("Baseline file not found");
    expect(cellElements(show)).toEqual([]);
    expect(h.logs.at(-1)?.event).toBe("baseline-error");
  });

  it("X17 a stored change for a debt that is not there", async () => {
    const { h, s } = await withX17();
    const text = readableText(await page(h, at(SCN), s));
    expect(text).toContain("unknown-reference");
    expect(text).toContain("debt-999");
    expect(text).toMatch(/\bchange\W{0,3}0\b/i);
  });

  it("X22 deleting that change repairs the scenario", async () => {
    const { h, s } = await withX17();
    const fields = { revision: "1" };
    expect((await post(h, at(SCN, "/changes/0/delete"), fields, s)).status).toBe(303);
    expect(storedChanges(h)).toEqual([]);
    expect(cellElements(await page(h, at(SCN), s))).not.toEqual([]);
  });

  it("X23 another change cannot be added before the repair", async () => {
    const { h, s } = await withX17();
    const fields = { kind: "remove-debt", target: "debt-001", revision: "1" };
    const response = await post(h, at(SCN, "/changes"), fields, s);
    expect(response.status).toBe(422);
    expect(response.body).toContain("unknown-reference");
    expect(h.repo.writes).toEqual([]);
  });

  it("X24 with a missing baseline a rename works and edits do not", async () => {
    const { h, s } = await signedIn();
    seed(h);
    baselineFails(h, "missing");
    const renamed = await post(h, at(SCN, "/rename"), { name: "New", revision: "1" }, s);
    expect(renamed.status).toBe(303);
    const edits = await post(h, at(SCN, "/edits"), { savings: "1", revision: "2" }, s);
    expect(edits.status).toBe(422);
    expect(edits.body).toContain("Baseline file not found");
    expect(h.logs.at(-1)?.event).toBe("baseline-error");
  });

  it("X28 two fixed costs of the largest amount", async () => {
    const { h, s } = await signedIn();
    expect(MAX).toBe(9_007_199_254_740_991);
    seed(h, { changes: [addFixedCost(m(MAX), "new-cost-1"), addFixedCost(m(MAX), "new-cost-2")] });
    const root = await page(h, at(SCN), s);
    expect(readableText(root)).toContain("Amounts are too large to calculate");
    expect(cellElements(root)).toEqual([]);
  });
});
