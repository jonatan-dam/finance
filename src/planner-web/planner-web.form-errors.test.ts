// T031 planner-web: refused form input (src/planner-web/SPEC.md § Routes, Form errors and Change fields;
// criteria W13 and W28). How a message is found without fixed markup: it is a line of text that the
// same page does not have without the error. "Naming the field" means that such a line has a word of
// the field's name.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  formTo,
  type HtmlElement,
  newLines,
  parsePage,
  readableText,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  CHANGE_POSTS,
  type ChangeKind,
  type Fields,
  type Harness,
  page,
  post,
  SCN,
  seed,
  type Session,
  signedIn,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";

/** A word of each field's name, as a message may write it. */
const FIELD_WORD: Readonly<Record<string, RegExp>> = {
  name: /\bname\b/i,
  label: /\blabel\b/i,
  principal: /\bprincipal\b/i,
  rate: /\brate\b/i,
  amortisation: /\bamortisation\b/i,
  term_months: /term/i,
  fee: /\bfee\b/i,
  property_value: /property/i,
  other_secured_debt: /secured/i,
  target: /\b(?:target|debt|income|cost|borrower)\b/i,
  gross_monthly: /gross/i,
  card_method: /method/i,
  table_number: /table/i,
  card_percent: /percent/i,
  monthly: /monthly/i,
  gross_yearly: /gross/i,
  other_debt: /debt/i,
  savings: /savings/i,
  "category.cat-food": /cat-food/i,
  direction: /direction|move/i,
};
const CHOICES = new Set(["target", "amortisation", "card_method"]);

/** Posts bad fields and gives the new lines of the 422 page, after the checks that hold for each one. */
async function refuse(
  { h, s }: { h: Harness; s: Session },
  target: string,
  fields: Fields,
  base: HtmlElement,
): Promise<{ root: HtmlElement; messages: string[] }> {
  const before = h.repo.all();
  const response = await post(h, target, fields, s);
  expect(response.status).toBe(422);
  expect(h.repo.writes).toEqual([]);
  expect(h.repo.all()).toEqual(before);
  expect(h.logs.at(-1)).toMatchObject({ status: 422, event: null });
  const root = parsePage(response.body);
  return { root, messages: newLines(root, base) };
}

const expectNamed = (messages: readonly string[], field: string): void => {
  const word = FIELD_WORD[field];
  if (word === undefined) throw new Error(`test setup: no word for ${field}`);
  expect(
    messages.filter((line) => word.test(line)).length,
    `${field}: ${messages.join(" | ")}`,
  ).toBeGreaterThan(0);
};

const TOO_LONG = "zq".repeat(51);

describe("W13 names", () => {
  const NAMES = ["", "   ", "\t\n", TOO_LONG, `${"\u{1f600}".repeat(50)}x`];

  it.each(NAMES)(
    "create with the name %j gives the list page with the form and a message",
    async (name) => {
      const { h, s } = await signedIn();
      const { root, messages } = await refuse(
        { h, s },
        "/scenarios",
        { name },
        await page(h, "/", s),
      );
      expectNamed(messages, "name");
      if (name.trim() !== "") {
        expect(control(formTo(root, "/scenarios"), "name").value).toBe(name);
        expect(readableText(root)).not.toContain(name);
      }
    },
  );

  it.each(["/rename", "/duplicate"])(
    "%s gives the compare page with the form and a message",
    async (rest) => {
      const { h, s } = await signedIn();
      seed(h);
      const base = await page(h, at(SCN), s);
      for (const name of NAMES) {
        const fields = { name, revision: "1" };
        const { root, messages } = await refuse({ h, s }, at(SCN, rest), fields, base);
        expectNamed(messages, "name");
        if (name.trim() === "") continue;
        expect(control(formTo(root, at(SCN, rest)), "name").value).toBe(name);
        expect(readableText(root)).not.toContain(name);
      }
    },
  );

  it("a name counts after trimming: 100 code units between spaces pass", async () => {
    const { h, s } = await signedIn();
    const name = "x".repeat(100);
    expect((await post(h, "/scenarios", { name: `  ${name}  ` }, s)).status).toBe(303);
    expect(h.repo.all().map((r) => r.document)).toMatchObject([{ name }]);
  });
});

describe("W13, W28 change fields", () => {
  const MONEY = ["", "zq731", "-1", "-0,01", "1.234,567", "7,654", "99999999999999999"];
  const OPTIONAL_MONEY = MONEY.slice(1);
  const RATE = ["", "zq731", "-1", "-0,5", "5,25 %"];
  const LABEL = ["", "   ", TOO_LONG];
  const CASES: Readonly<Record<ChangeKind, Readonly<Record<string, readonly string[]>>>> = {
    "add-loan": {
      label: LABEL,
      principal: MONEY,
      rate: RATE,
      amortisation: ["", "zq731"],
      term_months: ["", "0", "000", "-5", "+5", "1.5", "1e3", "zq731", "9007199254740992"],
      fee: MONEY,
      property_value: OPTIONAL_MONEY,
      other_secured_debt: OPTIONAL_MONEY,
    },
    "set-rate": { target: ["", "debt-999", "inc-001"], rate: RATE },
    "remove-debt": { target: ["", "debt-999", "fc-housing"] },
    "add-income": {
      label: LABEL,
      gross_monthly: MONEY,
      card_method: ["", "zq731"],
      card_percent: ["", "zq731", "-1", "100,01", "101"],
    },
    "remove-income": { target: ["", "inc-999"] },
    "add-fixed-cost": { label: LABEL, monthly: MONEY },
    "set-fixed-cost": { target: ["", "fc-999"], monthly: MONEY },
    "remove-fixed-cost": { target: ["", "fc-999"] },
    "set-borrower": { target: ["", "b9"], gross_yearly: MONEY, other_debt: MONEY },
    "remove-borrower": { target: ["", "b9", "new"] },
  };
  const rows = (Object.keys(CASES) as ChangeKind[]).flatMap((kind) =>
    Object.entries(CASES[kind]).map(([field, values]) => [kind, field, values] as const),
  );

  it.each(rows)(
    "%s: a bad %s gives 422, the form with the typed text, and a message without it",
    async (kind, field, values) => {
      const { h, s } = await signedIn();
      seed(h);
      const base = await page(h, at(SCN, `/changes/new?kind=${kind}`), s);
      for (const value of values) {
        const typed: Record<string, string> = { ...CHANGE_POSTS[kind].fields, [field]: value };
        const fields = { kind, revision: "1", ...typed };
        const { root, messages } = await refuse({ h, s }, at(SCN, "/changes"), fields, base);
        expectNamed(messages, field);
        const form = formTo(root, at(SCN, "/changes"));
        expect(control(form, "kind").value).toBe(kind);
        expect(control(form, "revision").value).toBe("1");
        for (const [name, text] of Object.entries(typed))
          if (!CHOICES.has(name) && text.trim() !== "")
            expect(control(form, name).value, name).toBe(text);
        if (/zq|999|\d{4}/.test(value)) expect(messages.join("\n")).not.toContain(value);
      }
    },
  );

  it("add-income with a table card and an empty table number", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const base = await page(h, at(SCN, "/changes/new?kind=add-income"), s);
    for (const table_number of ["", "   "]) {
      const typed = { ...CHANGE_POSTS["add-income"].fields, card_method: "table", table_number };
      const fields = { kind: "add-income", revision: "1", ...typed };
      const { messages } = await refuse({ h, s }, at(SCN, "/changes"), fields, base);
      expectNamed(messages, "table_number");
    }
  });

  it("a field that is not sent at all counts as empty", async () => {
    const { h, s } = await signedIn();
    seed(h);
    for (const [kind, field, values] of rows) {
      if (!values.includes("")) continue;
      const rest = Object.entries(CHANGE_POSTS[kind].fields).filter(([name]) => name !== field);
      const fields = { kind, revision: "1", ...Object.fromEntries(rest) };
      const name = `${kind} without ${field}`;
      expect((await post(h, at(SCN, "/changes"), fields, s)).status, name).toBe(422);
    }
    expect(h.repo.writes).toEqual([]);
  });

  it("each bad field gets a message, and a good one none", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const base = await page(h, at(SCN, "/changes/new?kind=add-loan"), s);
    const bad = { principal: "zq1", rate: "zq2", term_months: "0" };
    const fields = { kind: "add-loan", revision: "1", ...CHANGE_POSTS["add-loan"].fields, ...bad };
    const { messages } = await refuse({ h, s }, at(SCN, "/changes"), fields, base);
    for (const field of Object.keys(bad)) expectNamed(messages, field);
    for (const field of ["label", "fee", "property_value", "amortisation"])
      expect(messages.join("\n")).not.toMatch(FIELD_WORD[field] ?? /$^/);
  });

  it("a target that an earlier change removed is unknown", async () => {
    const { h, s } = await signedIn();
    seed(h, { changes: [{ kind: "remove-fixed-cost", fixedCostId: "fc-housing" }] });
    const fields = { kind: "set-fixed-cost", target: "fc-housing", monthly: "1", revision: "1" };
    const base = await page(h, at(SCN, "/changes/new?kind=set-fixed-cost"), s);
    expectNamed((await refuse({ h, s }, at(SCN, "/changes"), fields, base)).messages, "target");
  });

  it.each(["zq731", "", "ADD-LOAN"])(
    "an unknown kind %j gives 422 and the compare page",
    async (kind) => {
      const { h, s } = await signedIn();
      seed(h);
      const base = await page(h, at(SCN), s);
      const fields = { kind, revision: "1", target: "debt-001" };
      const { root, messages } = await refuse({ h, s }, at(SCN, "/changes"), fields, base);
      expect(messages).not.toEqual([]);
      expect(readableText(root)).not.toContain("zq731");
      expect(formTo(root, at(SCN, "/rename")).method).toBe("post");
    },
  );
});

describe("W13 moves and deletes that cannot be done", () => {
  it.each<[string, string, Fields]>([
    ["up on the first change", "/changes/0/move", { direction: "up" }],
    ["down on the last change", "/changes/1/move", { direction: "down" }],
    ["another direction", "/changes/0/move", { direction: "zq731" }],
    ["no direction", "/changes/0/move", {}],
    ["a move of a change that is not there", "/changes/2/move", { direction: "up" }],
    ["a delete of a change that is not there", "/changes/2/delete", {}],
    ["an index too large for a number", "/changes/99999999999999999999/delete", {}],
  ])("%s gives 422 and the compare page with a message", async (_name, rest, fields) => {
    const { h, s } = await signedIn();
    seed(h, { changes: TWO_COSTS });
    const base = await page(h, at(SCN), s);
    const { root, messages } = await refuse(
      { h, s },
      at(SCN, rest),
      { ...fields, revision: "1" },
      base,
    );
    expect(messages).not.toEqual([]);
    expect(readableText(root)).not.toContain("zq731");
    expect(formTo(root, at(SCN, "/changes/0/delete")).method).toBe("post");
  });
});

describe("W13 edits", () => {
  it.each(["savings", "category.cat-food"])(
    "a bad %s gives the compare page with the typed text and a message",
    async (field) => {
      const { h, s } = await signedIn();
      seed(h);
      const base = await page(h, at(SCN), s);
      for (const value of ["zq731", "-1", "7,654"]) {
        const typed = { savings: "5 000", "category.cat-other": "400", [field]: value };
        const { root, messages } = await refuse(
          { h, s },
          at(SCN, "/edits"),
          { ...typed, revision: "1" },
          base,
        );
        expectNamed(messages, field);
        expect(messages.join("\n")).not.toContain("zq731");
        const form = formTo(root, at(SCN, "/edits"));
        for (const [name, text] of Object.entries(typed))
          expect(control(form, name).value, name).toBe(text);
      }
    },
  );
});
