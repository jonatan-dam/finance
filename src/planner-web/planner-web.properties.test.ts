// T031 planner-web: property tests for the invariants of src/planner-web/SPEC.md § Invariants, over
// generated requests, baselines, scenarios and clocks. Seeds are fixed (tests/helpers/planner.ts). The
// formatMoney round trip is in planner-web.formatting.test.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  control,
  elements,
  formTo,
  type HtmlElement,
  parsePage,
  readableText,
} from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  baselineDocumentB,
  cellElements,
  cells,
  CHANGE_POSTS,
  encodeFields,
  evaluated,
  expectedCells,
  expectSafePage,
  expectSecurityHeaders,
  type Fields,
  FORM_TYPE,
  get,
  type Harness,
  HOST,
  IDLE_MS,
  MAX_BODY_BYTES,
  page,
  post,
  postRoutes,
  request,
  SCN,
  SCN_MISSING,
  seed,
  type Session,
  signedIn,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { caseArb, changeA } from "../../tests/helpers/planner.js";
import type { Plan } from "../planner/index.js";
import { rateToPercentString } from "../core/index.js";
import { parseBaseline } from "./index.js";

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

describe("invariant: every money value on the compare page is the planner's", () => {
  it("parseBaseline gives back every generated plan", () => {
    fc.assert(
      fc.property(caseArb, ({ plan }) => {
        expect(parseBaseline(baselineDocument(plan))).toEqual({ ok: true, value: plan });
      }),
    );
  });

  it("the data-value elements are exactly the evaluation, or none when the planner refuses", async () => {
    await fc.assert(
      fc.asyncProperty(caseArb, async ({ plan, changes, edits, options }) => {
        const { h, s } = await signedIn({ baseline: baselineDocument(plan), options });
        const value = seed(h, { changes, edits });
        const result = evaluated(h, value, plan);
        const root = await page(h, at(SCN), s);
        if (result.ok) expect(cells(root)).toEqual(expectedCells(result.value));
        else {
          expect(cellElements(root)).toEqual([]);
          expect(readableText(root)).toContain(result.error.kind);
        }
      }),
      { numRuns: 60 },
    );
  });
});

// ---- Requests ----

/** Request parts that are right (first in each list) or wrong. */
const PARTS = {
  method: ["POST", "GET", "PUT"],
  host: [HOST, "planner.example", "attacker.example", undefined],
  session: ["live", "none", "unknown"],
  type: [FORM_TYPE, "text/plain", undefined],
  csrf: ["right", "wrong", "absent"],
  origin: [undefined, `http://${HOST}`, "https://planner.example", "null", "https://other.example"],
  site: [undefined, "same-origin", "none", "cross-site", "same-site"],
  size: ["normal", "too large"],
} as const;
const part = <T>(values: readonly [T, ...T[]]): fc.Arbitrary<T> =>
  fc.oneof(
    { weight: 6, arbitrary: fc.constant(values[0]) },
    { weight: 4, arbitrary: fc.constantFrom(...values) },
  );
const requestArb = fc.record({
  route: fc.nat(postRoutes(SCN).length - 1),
  method: part<string>(PARTS.method),
  host: part<string | undefined>(PARTS.host),
  session: part<string>(PARTS.session),
  type: part<string | undefined>(PARTS.type),
  csrf: part<string>(PARTS.csrf),
  origin: part<string | undefined>(PARTS.origin),
  site: part<string | undefined>(PARTS.site),
  size: part<string>(PARTS.size),
});

describe("invariant: a write needs an accepted host, a live session, a form, its CSRF token and origin", () => {
  it("a request with anything wrong writes nothing; a right one writes once; each is logged once with every header", async () => {
    await fc.assert(
      fc.asyncProperty(requestArb, async (r) => {
        const { h, s } = await signedIn();
        seed(h, { changes: TWO_COSTS });
        const [, target = "", fields = {}] = postRoutes(SCN)[r.route] ?? [];
        const csrf = { right: { csrf: s.csrf }, wrong: { csrf: "wrong" } }[r.csrf] ?? {};
        const body = encodeFields({ ...csrf, ...(fields as Record<string, string>) });
        const cookie = { live: s.cookie, unknown: `planner_session=${"A".repeat(43)}` }[r.session];
        const headers = {
          host: r.host,
          cookie,
          "content-type": r.type,
          origin: r.origin,
          "sec-fetch-site": r.site,
        };
        const sent = r.size === "normal" ? body : `${body}&x=`.padEnd(MAX_BODY_BYTES + 1, "a");
        const before = h.repo.all();
        const logged = h.logs.length;
        const response = await h.web.handle(
          request(r.method, target, null, headers, r.method === "POST" ? sent : ""),
        );
        const right =
          r.method === "POST" &&
          (r.host === HOST || r.host === "planner.example") &&
          r.session === "live" &&
          r.type === FORM_TYPE &&
          r.csrf === "right" &&
          r.size === "normal" &&
          (r.origin === undefined || PARTS.origin.slice(1, 3).includes(r.origin as never)) &&
          (r.site === undefined || r.site === "same-origin" || r.site === "none");
        if (right) expect([response.status, h.repo.writes.length]).toEqual([303, 1]);
        else {
          expect(h.repo.writes).toEqual([]);
          expect(h.repo.all()).toEqual(before);
          expect(response.status).not.toBe(303);
        }
        expect(h.logs.length).toBe(logged + 1);
        expectSecurityHeaders(response);
        if (response.status !== 303) expectSafePage(response.body);
      }),
      { numRuns: 200 },
    );
  });

  it("no GET request writes, whatever its path and query", async () => {
    const segment = fc.constantFrom(
      "scenarios",
      SCN,
      SCN_MISSING,
      "changes",
      "0",
      "new",
      "delete",
      "move",
      "edits",
      "rename",
      "login",
      "",
      "..",
      "style.css",
    );
    const target = fc
      .tuple(fc.array(segment, { maxLength: 5 }), fc.string({ maxLength: 12 }))
      .map(([path, query]) => `/${path.join("/")}?kind=${encodeURIComponent(query)}`);
    await fc.assert(
      fc.asyncProperty(target, async (path) => {
        const { h, s } = await signedIn();
        seed(h, { changes: TWO_COSTS });
        const before = h.repo.all();
        const response = await get(h, path, s);
        expect(h.repo.writes).toEqual([]);
        expect(h.repo.all()).toEqual(before);
        expect(response.status).toBeLessThan(500);
        expectSecurityHeaders(response);
      }),
    );
  });
});

// ---- Text ----

/** Text full of characters that mean something in HTML. Never blank, at most 100 code units. */
const hostileText = fc
  .array(
    fc.constantFrom(
      "<",
      ">",
      "&",
      '"',
      "'",
      "/",
      "=",
      "-",
      "!",
      ";",
      "`",
      " ",
      "a",
      "é",
      "\u{1f600}",
      "<script>",
      "</td>",
      "-->",
      "&lt;",
      "&amp;",
      "onload=",
      "style=",
      "http://x.example",
      "//x.example",
    ),
    { minLength: 1, maxLength: 6 },
  )
  .map((parts) => `z${parts.join("")}z`);

/** Tags and attribute names in document order: what text must not be able to change. */
const structure = (root: HtmlElement): string[] =>
  elements(root).map((e) => [e.tag, ...e.attrs.keys()].join(" "));

describe("invariant: text from the baseline, scenarios and requests appears only escaped", () => {
  const withText = async (text: string): Promise<{ h: Harness; s: Session }> => {
    const baseline = baselineDocumentB() as JsonObject;
    for (const item of ["incomes[0]", "debts[0]", "fixed_costs[0]", "categories[0]"])
      setAt(baseline, `${item}.label`, text);
    const { h, s } = await signedIn({ baseline });
    seed(h, { name: text, changes: [changeA({ label: text })] });
    return { h, s };
  };
  const TARGETS = ["/", at(SCN), at(SCN, "/delete"), at(SCN, "/changes/new?kind=remove-debt")];

  it("hostile labels and names leave the markup as with plain text, and can be read back", async () => {
    const plain = await withText("plain");
    const expected = await Promise.all(TARGETS.map((t) => page(plain.h, t, plain.s)));
    await fc.assert(
      fc.asyncProperty(hostileText, async (text) => {
        const { h, s } = await withText(text);
        for (const [i, target] of TARGETS.entries()) {
          const root = await page(h, target, s);
          const base = expected[i];
          if (base === undefined) throw new Error("test setup");
          expect(structure(root), target).toEqual(structure(base));
          if (target === "/" || target === at(SCN)) expect(readableText(root)).toContain(text);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("a hostile typed field comes back as the field's value and changes no markup", async () => {
    const { h, s } = await signedIn();
    seed(h);
    const send = async (rate: string): Promise<HtmlElement> => {
      const fields = { kind: "add-loan", revision: "1", ...CHANGE_POSTS["add-loan"].fields, rate };
      const response = await post(h, at(SCN, "/changes"), fields, s);
      expect(response.status).toBe(422);
      return parsePage(response.body);
    };
    const plain = structure(await send("plain"));
    await fc.assert(
      fc.asyncProperty(hostileText, async (text) => {
        const root = await send(text);
        expect(structure(root)).toEqual(plain);
        expect(control(formTo(root, at(SCN, "/changes")), "rate").value).toBe(text);
      }),
    );
  });
});

describe("invariant: no log entry contains a value from a request, the baseline or a scenario", () => {
  it("entries hold only the SPEC's words and a status, whatever is sent", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1 }), fc.string(), async (a, b) => {
        const { h, s } = await signedIn();
        seed(h, { name: "x" });
        await get(h, `/${encodeURIComponent(a)}`, s, { "x-text": b });
        await post(h, "/scenarios", { name: a, [a]: b }, s);
        await post(h, at(SCN, "/edits"), { savings: a, revision: b }, s);
        for (const entry of h.logs) {
          expect(Object.keys(entry).sort()).toEqual(["event", "method", "route", "status"]);
          expect(["GET", "POST", "OTHER"]).toContain(entry.method);
          expect(["login", "list", "create", "edits", "unmatched"]).toContain(entry.route);
          expect(["login", null]).toContain(entry.event);
          expect([200, 303, 404, 422]).toContain(entry.status);
        }
      }),
    );
  });
});

// ---- Revisions ----

type Command = {
  readonly route: number;
  readonly revision: "current" | "stale" | "bad";
  readonly bad: boolean;
};
const commandArb: fc.Arbitrary<Command> = fc.record({
  route: fc.nat(postRoutes(SCN).length - 1),
  revision: fc.oneof(
    { weight: 4, arbitrary: fc.constant("current" as const) },
    { weight: 1, arbitrary: fc.constantFrom("stale" as const, "bad" as const) },
  ),
  bad: fc.oneof(
    { weight: 4, arbitrary: fc.constant(false) },
    { weight: 1, arbitrary: fc.constant(true) },
  ),
});

describe("invariant: a successful write raises the revision by one, a refused write changes nothing", () => {
  it("over generated sequences of good, stale and bad writes", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(commandArb, { maxLength: 10 }), async (commands) => {
        const { h, s } = await signedIn();
        seed(h, { changes: TWO_COSTS });
        for (const { route, revision, bad } of commands) {
          const [name = "", target = "", fields = {}] = postRoutes(SCN)[route] ?? [];
          const before = h.repo.all();
          const current = before.find((r) => r.id === SCN)?.revision;
          const sent = { current: current ?? 1, stale: (current ?? 1) + 1, bad: "zq" }[revision];
          const spoiled = { name: "", kind: "zq", direction: "zq", savings: "zq" };
          const posted: Fields = {
            ...(fields as Record<string, string>),
            ...(bad ? spoiled : {}),
            revision: String(sent),
          };
          const { status } = await post(h, target, posted, s);
          const after = h.repo.all();
          const others = (records: typeof after) => records.filter((r) => r.id !== SCN);
          const now = after.find((r) => r.id === SCN)?.revision;
          if (status !== 303) expect(after, name).toEqual(before);
          else if (name === "create" || name === "duplicate") {
            expect(now).toBe(current);
            const known = new Set(before.map((r) => r.id));
            const added = after.filter((r) => !known.has(r.id));
            expect(added.map((r) => r.revision)).toEqual([1]);
          } else {
            expect(others(after)).toEqual(others(before));
            expect(now).toBe(name === "delete" ? undefined : (current ?? 0) + 1);
          }
          const usesRevision = name !== "create" && name !== "duplicate";
          if (usesRevision && revision !== "current") expect(status, name).not.toBe(303);
        }
      }),
      { numRuns: 60 },
    );
  });
});

// ---- Sessions ----

describe("invariant: a session that was refused as idle is never accepted again", () => {
  it("follows a model with the time of the last accepted request", async () => {
    const wait = fc.oneof(
      fc.constantFrom(0, 1, IDLE_MS - 1, IDLE_MS, IDLE_MS + 1),
      fc.nat(2 * IDLE_MS),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(wait, { minLength: 1, maxLength: 12 }), async (waits) => {
        const { h, s } = await signedIn();
        let seen = h.clock.now;
        let alive = true;
        for (const ms of waits) {
          h.clock.now += ms;
          const expired: boolean = alive && h.clock.now - seen > IDLE_MS;
          alive &&= !expired;
          expect((await get(h, "/", s)).status).toBe(alive ? 200 : 401);
          expect(h.logs.at(-1)?.event).toBe(expired ? "session-expired" : null);
          if (alive) seen = h.clock.now;
        }
      }),
    );
  });
});
