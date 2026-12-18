// T042 planner-web: property tests for the invariants marked (T039) in src/planner-web/SPEC.md §
// Invariants, for the JSON routes: no write (P7), no planner data without a session and token (P8),
// the shape of every amount (P9), and a preview that shows what the compare page shows after saving
// (P10). The handler is called directly. Every value is invented.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type HtmlElement, readableText } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineFails,
  CHANGE_POSTS,
  cellElements,
  cells,
  encodeFields,
  FORM_TYPE,
  type Fields,
  type Harness,
  HOST,
  IDLE_MS,
  MAX_BODY_BYTES,
  page,
  post,
  request,
  SCN,
  SCN_MISSING,
  type Session,
  seed,
  signedIn,
  syntheticContext,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { PreviewResponse, ResultResponse } from "../../tests/helpers/planner-web-client.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { bpRate, caseArb, m, plannerData, unknownFactsArb } from "../../tests/helpers/planner.js";
import { rateToPercentString } from "../core/index.js";
import type { Plan } from "../planner/index.js";
import { formatMoney, type WebResponse } from "./index.js";

/** A plan as a version-1 baseline document. */
function baselineDocument(plan: Plan): unknown {
  return {
    _synthetic: true,
    version: 1,
    incomes: plan.incomes.map(({ id, label, amount }) => {
      if (amount.kind === "net") return { id, label, net_monthly_ore: amount.monthly };
      const { card, monthly } = amount;
      return {
        id,
        label,
        gross_monthly_ore: monthly,
        card:
          card.method === "table"
            ? { method: card.method, table_number: card.tableNumber }
            : { method: card.method, percent: rateToPercentString(card.percent) },
      };
    }),
    debts: plan.debts.map((d) => ({
      id: d.id,
      label: d.label,
      balance_ore: d.balance,
      rate: rateToPercentString(d.annualRate),
      amortisation: d.amortisation,
      term:
        d.term.kind === "months"
          ? { kind: d.term.kind, months: d.term.months }
          : { kind: d.term.kind, payment_ore: d.term.payment },
      fee_per_payment_ore: d.feePerPayment,
      ...(d.creditLimit === null ? {} : { credit_limit_ore: d.creditLimit }),
    })),
    fixed_costs: plan.fixedCosts.map(({ id, label, monthly }) => ({
      id,
      label,
      monthly_ore: monthly,
    })),
    categories: plan.categories.map(({ id, label, pastMonthly }) => ({
      id,
      label,
      past_monthly_ore: pastMonthly,
    })),
    borrowers: plan.borrowers.map((b) => ({
      id: b.id,
      gross_yearly_ore: b.grossYearlyIncome,
      other_debt_ore: b.otherDebt,
    })),
  };
}

const previewEdits = (id = SCN): string => at(id, "/preview/edits");
const previewChange = (id = SCN): string => at(id, "/preview/changes");

/** The parsed JSON body of an answer. */
function parsed(response: WebResponse): PreviewResponse {
  return JSON.parse(response.body) as PreviewResponse;
}

type Route = "client-script" | "evaluation" | "preview-edits" | "preview-change";
const ROUTES: readonly Route[] = ["client-script", "evaluation", "preview-edits", "preview-change"];
const targetOf = (route: Exclude<Route, "client-script">, id = SCN): string =>
  route === "evaluation"
    ? at(id, "/evaluation")
    : route === "preview-edits"
      ? previewEdits(id)
      : previewChange(id);

// ---- P7 no write ----

const weighted = <T>(right: T, others: readonly T[]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 7, arbitrary: fc.constant(right) },
    { weight: 3, arbitrary: fc.constantFrom(right, ...others) },
  );

const request7 = fc.record({
  route: fc.constantFrom(...ROUTES),
  method: weighted("right", ["GET", "POST", "PUT", "DELETE"]),
  host: weighted<string | undefined>(HOST, ["attacker.example", undefined]),
  session: weighted("live", ["none", "unknown"]),
  type: weighted<string | undefined>(FORM_TYPE, ["text/plain", undefined]),
  token: weighted("right", ["wrong", "absent"]),
  origin: weighted<string | undefined>(undefined, ["null", "https://other.example"]),
  site: weighted<string | undefined>(undefined, ["same-origin", "cross-site", "none"]),
  large: weighted(false, [true]),
  id: weighted(SCN, [SCN_MISSING, "bad id"]),
  revision: weighted<string | undefined>("1", ["0", "2", "abc", "", undefined]),
  valid: weighted(true, [false]),
  junk: fc.constantFrom<Fields>({ savings: "zq" }, { kind: "nope" }, {}),
  file: fc.constantFrom("planner", "render", "nope", "A_b"),
  state: weighted("normal", [
    "baseline missing",
    "baseline throws",
    "get fails",
    "get throws",
    "unreadable",
  ]),
});

describe("P7 no request to a JSON route or the script route writes", () => {
  it("the repository sees no create, update or remove and the stored documents stay the same", async () => {
    const seen = { script: 0, evaluation: 0, "preview-edits": 0, "preview-change": 0 };
    await fc.assert(
      fc.asyncProperty(request7, async (r) => {
        const { h, s } = await signedIn();
        seed(h, { changes: TWO_COSTS });
        if (r.state === "baseline missing") baselineFails(h, "missing");
        if (r.state === "baseline throws") h.baseline.answer = new Error("synthetic");
        if (r.state === "get fails") h.repo.failures.get = { kind: "storage" };
        if (r.state === "get throws") h.repo.failures.get = new Error("synthetic");
        if (r.state === "unreadable") h.repo.seed(SCN, { _synthetic: true, nonsense: 42 });
        const before = h.repo.all();
        const cookie = {
          live: s.cookie,
          none: undefined,
          unknown: `planner_session=${"A".repeat(43)}`,
        }[r.session];
        const fields: Fields = !r.valid
          ? r.junk
          : r.route === "preview-edits"
            ? { savings: "6 000" }
            : r.route === "preview-change"
              ? { kind: "remove-debt", target: "debt-001" }
              : {};
        const form = encodeFields({
          csrf: s.csrf,
          ...fields,
          ...(r.revision === undefined ? {} : { revision: r.revision }),
        });
        const body = r.large ? `${form}&x=`.padEnd(MAX_BODY_BYTES + 1, "a") : form;
        const token = { right: s.csrf, wrong: "wrong", absent: undefined }[r.token];
        const normal = r.route.startsWith("preview") ? "POST" : "GET";
        const method = r.method === "right" ? normal : r.method;
        const target =
          r.route === "client-script" ? `/client/${r.file}.js` : targetOf(r.route, r.id);
        const response = await h.web.handle(
          request(
            method,
            target,
            null,
            {
              host: r.host,
              cookie,
              "content-type": r.type,
              "x-csrf-token": token,
              origin: r.origin,
              "sec-fetch-site": r.site,
            },
            method === "GET" ? "" : body,
          ),
        );
        expect(h.repo.writes).toEqual([]);
        expect(h.repo.all()).toEqual(before);
        if (r.route === "client-script") {
          if (response.status === 200) seen.script += 1;
        } else if (response.headers["content-type"]?.startsWith("application/json") === true) {
          if (parsed(response).kind === "result") seen[r.route] += 1;
        }
      }),
      { numRuns: 400 },
    );
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(2);
  });
});

// ---- P8 no planner data without a session and a token ----

const flip = (t: string): string => `${t.startsWith("A") ? "B" : "A"}${t.slice(1)}`;
const tokenArb = fc.constantFrom(
  "absent",
  "empty",
  "changed",
  "added",
  "removed",
  "other",
  "right",
);
// Mostly a live session and nothing else wrong, so that the token alone decides in many runs.
const sessionArb = weighted("live", ["absent", "unknown", "malformed", "logged-out", "idle"]);
const rarely = weighted(false, [true]);

describe("P8 without a valid session or a matching token the answer is the refused answer", () => {
  it("exactly the stated refusal, in the pipeline's order, and a control request gives a result", async () => {
    const seen = { session: 0, "media-type": 0, "too-large": 0, csrf: 0, controls: 0 };
    /** Runs where a wrong token was the only thing wrong, for each kind of wrong token. */
    const tokenOnly = { absent: 0, empty: 0, changed: 0, added: 0, removed: 0, other: 0 };
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<Exclude<Route, "client-script">>(
          "evaluation",
          "preview-edits",
          "preview-change",
        ),
        sessionArb,
        tokenArb,
        rarely,
        rarely,
        rarely,
        async (route, session, token, wrongType, large, crossSite) => {
          const { h, s } = await signedIn();
          seed(h, { changes: TWO_COSTS });
          const isPost = route !== "evaluation";
          const fields: Fields =
            route === "preview-change"
              ? { kind: "remove-debt", target: "debt-001", revision: "1" }
              : { savings: "6 000", revision: "1" };
          const send = (
            cookie: string | undefined,
            csrfHeader: string | undefined,
            type: string,
            big: boolean,
            site: string | undefined,
          ): Promise<WebResponse> => {
            const form = encodeFields({ csrf: s.csrf, ...fields });
            const sized = big ? `${form}&x=`.padEnd(MAX_BODY_BYTES + 1, "a") : form;
            return h.web.handle(
              request(
                isPost ? "POST" : "GET",
                targetOf(route),
                null,
                {
                  cookie,
                  "content-type": isPost ? type : undefined,
                  "x-csrf-token": csrfHeader,
                  "sec-fetch-site": site,
                },
                isPost ? sized : "",
              ),
            );
          };
          // Control: live session, right token, nothing else wrong. Sent first.
          const control = await send(s.cookie, s.csrf, FORM_TYPE, false, undefined);
          expect(parsed(control).kind).toBe("result");
          seen.controls += 1;
          let cookie: string | undefined = s.cookie;
          if (session === "absent") cookie = undefined;
          if (session === "unknown") cookie = `planner_session=${"A".repeat(43)}`;
          if (session === "malformed") cookie = "planner_session=";
          if (session === "logged-out") await post(h, "/logout", {}, s);
          if (session === "idle") h.clock.now += IDLE_MS + 1;
          const header = {
            absent: undefined,
            empty: "",
            changed: flip(s.csrf),
            added: `${s.csrf}x`,
            removed: s.csrf.slice(0, -1),
            other: "wrong",
            right: s.csrf,
          }[token];
          const type = wrongType ? "text/plain" : FORM_TYPE;
          const before = h.repo.all();
          const response = await send(
            cookie,
            header,
            type,
            large,
            crossSite ? "cross-site" : undefined,
          );
          let reason: string | null = null;
          if (session !== "live") reason = "session";
          else if (isPost && wrongType) reason = "media-type";
          else if (isPost && large) reason = "too-large";
          else if (isPost && token !== "right") reason = "csrf";
          else if (crossSite) reason = "csrf";
          if (reason === null) expect(parsed(response).kind).toBe("result");
          else {
            expect(parsed(response)).toEqual({ kind: "refused", reason });
            seen[reason as keyof typeof seen] += 1;
            if (isPost && reason === "csrf" && !crossSite && token !== "right")
              tokenOnly[token] += 1;
          }
          expect(h.repo.all()).toEqual(before);
        },
      ),
      { numRuns: 300 },
    );
    for (const [name, n] of Object.entries({ ...seen, ...tokenOnly }))
      expect(n, name).toBeGreaterThan(2);
  });
});

// ---- P9 amounts ----

type Found = { n: number; nulls: number; negative: number };

/** Every object with an `ore` or a `text` key must be a WireAmount: a safe integer or null, and its text. */
function checkAmounts(value: unknown, found: Found): void {
  if (Array.isArray(value)) {
    for (const v of value) checkAmounts(v, found);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  const o = value as Record<string, unknown>;
  if ("ore" in o || "text" in o) {
    expect(Object.keys(o).sort()).toEqual(["ore", "text"]);
    const ore = o.ore;
    expect(ore === null || Number.isSafeInteger(ore)).toBe(true);
    expect(o.text).toBe(ore === null ? "-" : formatMoney(m(ore as number)));
    found.n += 1;
    if (ore === null) found.nulls += 1;
    else if ((ore as number) < 0) found.negative += 1;
    return;
  }
  for (const v of Object.values(o)) checkAmounts(v, found);
}

describe("P9 every WireAmount is an integer or null with the server's text", () => {
  it("evaluation with facts made unknown", async () => {
    const found: Found = { n: 0, nulls: 0, negative: 0 };
    let results = 0;
    await fc.assert(
      fc.asyncProperty(
        caseArb,
        unknownFactsArb,
        async ({ plan, changes, edits, options }, unknown) => {
          const context = { ...syntheticContext(), data: plannerData({ unknown }) };
          const { h, s } = await signedIn({ baseline: baselineDocument(plan), options, context });
          seed(h, { changes, edits });
          const body = parsed(await h.web.handle(request("GET", targetOf("evaluation"), s)));
          if (body.kind === "result") {
            results += 1;
            expect(body.rows.length).toBeGreaterThan(0);
          }
          checkAmounts(body, found);
        },
      ),
      { numRuns: 60 },
    );
    expect(results).toBeGreaterThan(20);
    expect(found.nulls).toBeGreaterThan(0);
    expect(found.negative).toBeGreaterThan(0);
  });
});

// ---- P10 the preview shows what the compare page shows ----

/** Checks every text of `r` against the compare page `root` (SPEC § Pages, compare). */
function expectSameAsPage(r: ResultResponse, root: HtmlElement): void {
  const shown = cells(root);
  const edited = new Set(
    cellElements(root)
      .filter(([, e]) => e.attrs.get("data-edited") === "true")
      .map(([path]) => path),
  );
  const differencePath = (key: string): string | null => {
    if (key === "budget.available" || key === "budget.unallocated") return null;
    if (key === "budget.savings.amount") return "difference.savings";
    if (key === "budget.shortfall") return "difference.shortfall";
    if (key.startsWith("budget.categories.")) return `difference.${key.slice("budget.".length)}`;
    return `difference.${key}`;
  };
  for (const w of r.rows) {
    for (const side of ["baseline", "scenario"] as const) {
      const a = w[side];
      if (a === null) expect(shown, `${side}.${w.key}`).not.toHaveProperty([`${side}.${w.key}`]);
      else expect(a.text, `${side}.${w.key}`).toBe(shown[`${side}.${w.key}`]);
    }
    const d = differencePath(w.key);
    if (d === null) expect(w.difference, w.key).toBeNull();
    else expect(w.difference?.text, w.key).toBe(shown[d]);
    expect(w.edited, w.key).toBe(edited.has(`scenario.${w.key}`));
  }
  for (const side of ["baseline", "scenario"] as const)
    for (const k of r.lending[side])
      for (const part of ["limit", "actual"] as const)
        expect(k[part].text, `${side}.${k.key}.${part}`).toBe(
          shown[`${side}.lending.${k.key}.${part}`],
        );
  expect(r.deduction?.text ?? null).toBe(shown["interestDeduction.yearly"] ?? null);
}

/** Previews `fields`, saves the same fields, and compares with the compare page. Returns the answer's kind. */
async function previewThenSave(
  h: Harness,
  s: Session,
  route: "edits" | "changes",
  fields: Fields,
): Promise<string> {
  const all = { ...fields, revision: "1" };
  const target = route === "edits" ? previewEdits() : previewChange();
  const body = parsed(await post(h, target, all, s, { "x-csrf-token": s.csrf }));
  if (body.kind !== "result" && body.kind !== "planner-error") return body.kind;
  const saved = await post(h, at(SCN, `/${route}`), all, s);
  expect(saved.status, "the same input is saved").toBe(303);
  const root = await page(h, at(SCN), s);
  checkAmounts(body, { n: 0, nulls: 0, negative: 0 });
  if (body.kind === "result") expectSameAsPage(body, root);
  else {
    expect(cellElements(root)).toEqual([]);
    for (const line of body.lines) expect(readableText(root)).toContain(line);
  }
  return body.kind;
}

const moneyText = fc
  .tuple(
    fc.integer({ min: 0, max: 200_000 }),
    fc.integer({ min: 0, max: 99 }),
    fc.constantFrom(0, 1, 2),
  )
  .map(([whole, cents, style]) => {
    const c = String(cents).padStart(2, "0");
    if (style === 0) return `${String(whole).replace(/\B(?=(\d{3})+$)/g, " ")},${c}`;
    return style === 1 ? `${String(whole)}.${c}` : `${String(whole)},${c}`;
  });

describe("P10 the preview equals the compare page after the same input is saved", () => {
  it("edits", async () => {
    const seen: Record<string, number> = {};
    await fc.assert(
      fc.asyncProperty(
        caseArb,
        fc.option(moneyText, { nil: "" }),
        fc.array(fc.option(moneyText, { nil: "" }), { minLength: 8, maxLength: 8 }),
        async ({ plan, changes, edits, options }, savings, cats) => {
          const { h, s } = await signedIn({ baseline: baselineDocument(plan), options });
          seed(h, { changes, edits });
          const fields: Record<string, string> = { savings };
          for (const [i, c] of plan.categories.entries())
            fields[`category.${c.id}`] = cats[i] ?? "";
          const kind = await previewThenSave(h, s, "edits", fields);
          seen[kind] = (seen[kind] ?? 0) + 1;
        },
      ),
      { numRuns: 60 },
    );
    expect(seen.result ?? 0).toBeGreaterThan(20);
  });

  it("added changes of six kinds on generated baselines", async () => {
    const seen: Record<string, number> = {};
    await fc.assert(
      fc.asyncProperty(
        caseArb,
        fc.nat(),
        moneyText,
        fc.integer({ min: 0, max: 2000 }),
        fc.constantFrom(0, 1, 2, 3, 4, 5),
        async ({ plan, changes, edits, options }, pick, money, bp, which) => {
          const { h, s } = await signedIn({ baseline: baselineDocument(plan), options });
          seed(h, { changes, edits });
          const nth = (list: readonly { readonly id: string }[]): string =>
            list[pick % Math.max(1, list.length)]?.id ?? "none";
          const debt = nth(plan.debts);
          const income = nth(plan.incomes);
          const cost = nth(plan.fixedCosts);
          const rate = rateToPercentString(bpRate(bp)).replace(".", ",");
          const six: Fields[] = [
            { kind: "set-rate", target: debt, rate },
            { kind: "remove-debt", target: debt },
            { kind: "remove-income", target: income },
            { kind: "set-fixed-cost", target: cost, monthly: money },
            { kind: "remove-fixed-cost", target: cost },
            { kind: "add-fixed-cost", label: "new cost", monthly: money },
          ];
          const kind = await previewThenSave(h, s, "changes", six[which] as Fields);
          seen[kind] = (seen[kind] ?? 0) + 1;
        },
      ),
      { numRuns: 60 },
    );
    expect(seen.result ?? 0).toBeGreaterThan(10);
  });

  for (const [kind, example] of Object.entries(CHANGE_POSTS)) {
    it(`fixed example: ${kind} on baseline B`, async () => {
      const { h, s } = await signedIn();
      seed(h, { changes: [] });
      expect(await previewThenSave(h, s, "changes", { kind, ...example.fields })).toBe("result");
    });
  }
});
