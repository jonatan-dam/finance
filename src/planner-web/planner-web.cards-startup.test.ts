// T176 planner-web: the card balances through `runPlannerWeb` with a synthetic store (src/planner-web/SPEC.md § Card
// balances; criterion W148, stderr in W149, example S13). The setup is example E2 of src/planner-baseline/SPEC.md, in
// tests/helpers/startup-stored.ts, with `acc-002` as a credit card. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { cardRow } from "../../tests/helpers/baseline-data.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readableText } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Json } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, kr, page, SCN, signedIn } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CARDS_HEADING,
  CARDS_PARAGRAPH,
  cardsPart,
  hasCards,
  OFF_BUDGET,
  REASON_TEXTS,
} from "../../tests/helpers/planner-web-cards.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BASELINE_ROUTES,
  fakeStored,
  type SourceBlock,
  sourceBlock,
  viewV,
  withAttribute,
} from "../../tests/helpers/planner-web-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { StoredBalance } from "../../tests/helpers/reconcile.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { okOf } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  createScenario,
  get,
  getPage,
  installStartupGuards,
  post,
  postPreview,
  READY,
  type Setup,
  type Visitor,
} from "../../tests/helpers/startup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  fill,
  lastLogged,
  type SetupEdits,
  setUpE2,
  visit,
  withStore,
} from "../../tests/helpers/startup-stored.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { A1, A2 } from "../../tests/helpers/stored-baseline.js";

installStartupGuards();

/** For a run with a real store, a socket and many requests. */
const PATIENCE_MS = 30_000;

const CHECK = "profiles.profile-b.balance_check";
const NICKNAME = "example card";

const everyday: Json = {
  id: A1,
  bank: "bank-a",
  nickname: "everyday",
  kind: "checking",
  on_budget: true,
};
const creditCard = (over: Readonly<Record<string, Json>> = {}): Json => ({
  id: A2,
  bank: "bank-b",
  nickname: NICKNAME,
  kind: "credit_card",
  on_budget: false,
  ...over,
});

/** The config of S13; an edit of null leaves its path out. */
const setUpS13 = (edits: SetupEdits = {}): Promise<Setup> =>
  setUpE2({
    accounts: [everyday, creditCard()],
    "profiles.profile-b.balance_type": "ITAV",
    [CHECK]: { includes_pending: false, sign: "owed_negative" },
    ...edits,
  });

/** Stored balances of the card in S13: number, day, type and amount. */
const FIRST_BALANCE = cardRow(A2, [1, "2026-05-08", "ITAV", -250_000]);
const SECOND_BALANCE = cardRow(A2, [2, "2026-05-09", "ITAV", 3_000]);

/** Saves one more balance of the card, as an import does. */
const addBalance = (setup: Setup, putBalance: StoredBalance): Promise<void> =>
  withStore(setup, async ({ imports }) => {
    const { revision, state } = okOf(await imports.state(A2));
    okOf(await imports.commit(A2, revision, { state, putBalance }));
  });

/** The setup of S13 with its store filled, and with these balances of the card. */
async function filled(balances: readonly StoredBalance[], edits: SetupEdits = {}): Promise<Setup> {
  const setup = await setUpS13(edits);
  await fill(setup);
  for (const balance of balances) await addBalance(setup, balance);
  return setup;
}

/** `data-card` and the line of each card on the list page, loaded again. */
const linesOf = async (visitor: Visitor): Promise<unknown> =>
  cardsPart(await getPage(visitor, "/")).lines;

describe("W148 the line of a card from the config and the store (example S13)", {
  timeout: PATIENCE_MS,
}, () => {
  it("a stored balance is on the list page with the nickname and on_budget of the config, and the rows are those of S1", async () => {
    const { visitor } = await visit(await filled([FIRST_BALANCE]));
    const root = await getPage(visitor, "/");
    const { heading, paragraph, lines } = cardsPart(root);
    expect(heading.children).toEqual([CARDS_HEADING]);
    expect(paragraph).toBe(CARDS_PARAGRAPH);
    expect(lines).toEqual([
      [A2, `${NICKNAME}: you owe ${kr(250_000)}, balance fetched 2026-05-08${OFF_BUDGET}`],
    ]);
    // The block of view V, whose rows W133 compares with the table of S1.
    const { h, s } = await signedIn({ stored: fakeStored(viewV()).source });
    const s1 = sourceBlock(await page(h, "/", s));
    const parts = ({ months, rows, lines: rest, after }: SourceBlock) => ({
      ...{ months, rows, rest, after },
    });
    expect(parts(sourceBlock(root))).toEqual(parts(s1));
  });

  it("a balance stored during the run is in the next page load, without a restart", async () => {
    const setup = await filled([FIRST_BALANCE]);
    const { visitor } = await visit(setup);
    expect(await linesOf(visitor)).toEqual([
      [A2, `${NICKNAME}: you owe ${kr(250_000)}, balance fetched 2026-05-08${OFF_BUDGET}`],
    ]);
    await addBalance(setup, SECOND_BALANCE);
    expect(await linesOf(visitor)).toEqual([
      [A2, `${NICKNAME}: the bank owes you ${kr(3_000)}, balance fetched 2026-05-09${OFF_BUDGET}`],
    ]);
  });

  it("without a stored balance the line says that none is stored", async () => {
    const { visitor } = await visit(await filled([]));
    expect(await linesOf(visitor)).toEqual([
      [A2, `${NICKNAME}: ${REASON_TEXTS["no-balance"]}${OFF_BUDGET}`],
    ]);
  });

  it("when the profile has no balance_check the line says that the config does not say how to read it", async () => {
    const { visitor } = await visit(await filled([FIRST_BALANCE], { [CHECK]: null }));
    expect(await linesOf(visitor)).toEqual([
      [A2, `${NICKNAME}: ${REASON_TEXTS["not-configured"]}${OFF_BUDGET}`],
    ]);
  });

  it("with on_budget true the line has no text about the budget", async () => {
    const edits = { accounts: [everyday, creditCard({ on_budget: true })] };
    const { visitor } = await visit(await filled([FIRST_BALANCE], edits));
    expect(await linesOf(visitor)).toEqual([
      [A2, `${NICKNAME}: you owe ${kr(250_000)}, balance fetched 2026-05-08`],
    ]);
  });

  it("several cards are in the order of the config, each with its own nickname and balance", async () => {
    const accounts = [
      creditCard({ id: "acc-009", bank: "bank-a", nickname: "ninth card" }),
      everyday,
      creditCard(),
      creditCard({ id: "acc-003", nickname: "third card" }),
    ];
    const { visitor } = await visit(await filled([FIRST_BALANCE], { accounts }));
    expect(await linesOf(visitor)).toEqual([
      ["acc-009", `ninth card: ${REASON_TEXTS["not-configured"]}${OFF_BUDGET}`],
      [A2, `${NICKNAME}: you owe ${kr(250_000)}, balance fetched 2026-05-08${OFF_BUDGET}`],
      ["acc-003", `third card: ${REASON_TEXTS["no-balance"]}${OFF_BUDGET}`],
    ]);
  });

  it("a card balance is old from old_after_days of the config", async () => {
    const edits = { "planner_web.stored_baseline": { old_after_days: 1 } };
    const setup = await filled([FIRST_BALANCE], edits);
    const { visitor } = await visit(setup);
    // Today is 2026-05-10, so a balance is old before 2026-05-09.
    expect(await linesOf(visitor)).toEqual([
      [
        A2,
        `${NICKNAME}: you owe ${kr(250_000)}, balance fetched 2026-05-08, older than 1 days${OFF_BUDGET}`,
      ],
    ]);
    await addBalance(setup, SECOND_BALANCE);
    expect(await linesOf(visitor)).toEqual([
      [A2, `${NICKNAME}: the bank owes you ${kr(3_000)}, balance fetched 2026-05-09${OFF_BUDGET}`],
    ]);
  });

  it("a stored balance that is not valid gives the stored-invalid line, and no part", async () => {
    const setup = await filled([FIRST_BALANCE]);
    const { run, visitor } = await visit(setup);
    expect(hasCards(await getPage(visitor, "/"))).toBe(true);
    const { day, document } = SECOND_BALANCE;
    await addBalance(setup, { day, document: { ...document, amount: "synthetic, no amount" } });
    const root = await getPage(visitor, "/");
    expect(readableText(root)).toContain("Stored data is not valid (card balance of acc-002)");
    expect(hasCards(root)).toBe(false);
    expect(withAttribute(root, "data-baseline-sources")).toEqual([]);
    expect(lastLogged(run)).toMatchObject({ route: "list", status: 200, event: "baseline-error" });
  });
});

describe("W149 stderr", { timeout: PATIENCE_MS }, () => {
  it("has no nickname, id, day or amount of a card, also with a card balance that is not valid", async () => {
    const accounts = [everyday, creditCard({ nickname: "cardmarker name" })];
    const setup = await filled([FIRST_BALANCE], { accounts });
    const { run, visitor } = await visit(setup);
    const path = await createScenario(visitor, "Example");
    const visitAll = async (): Promise<void> => {
      for (const [name, method, target, fields] of BASELINE_ROUTES) {
        const own = target.replace(at(SCN), path);
        if (method === "GET") await get(visitor, own);
        else await (name.startsWith("preview-") ? postPreview : post)(visitor, own, fields);
      }
    };
    const { body } = await get(visitor, "/");
    for (const shown of ["cardmarker name", A2, "2026-05-08", kr(250_000)])
      expect(body, "the page shows it").toContain(shown);
    await visitAll();

    const { day, document } = SECOND_BALANCE;
    await addBalance(setup, { day, document: { ...document, amount: "synthetic, no amount" } });
    expect((await get(visitor, "/")).body).toContain("(card balance of acc-002)");
    await visitAll();

    const lines = run.err.filter((line) => line !== READY);
    expect(lines.length).toBeGreaterThan(2 * BASELINE_ROUTES.length);
    for (const line of lines) {
      expect(Object.keys(JSON.parse(line) as object)).toEqual([
        "method",
        "route",
        "status",
        "event",
      ]);
      // The last two parts are an amount in øre and one as the page writes it.
      expect(line).not.toMatch(/cardmarker|acc-00|\d{4}-\d{2}|\d{4,}|\d\s\d{3}/);
    }
  });
});
