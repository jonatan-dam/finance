// T216 planner-web: an entry that is saved through `runPlannerWeb`, with the day of `io.now` in `sync.timezone`
// (src/planner-web/SPEC.md § Investment forms, The current day; criterion W151). Every fund, day and amount is synthetic.
import { expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { parsePage } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  formPath,
  hiddenFields,
  MESSAGES,
  messagesOn,
  NEW_FUND,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fundPath, tableOf } from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { kr } from "../../tests/helpers/planner-web.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  getPage,
  installStartupGuards,
  logIn,
  newestLink,
  post,
  setConfig,
  setUpStartup,
  startReady,
  type Visitor,
} from "../../tests/helpers/startup.js";

installStartupGuards();

/** Opens the form at `path` and sends it with these typed texts. */
async function submit(visitor: Visitor, path: string, typed: Readonly<Record<string, string>>) {
  const hidden = hiddenFields(await getPage(visitor, path), path);
  return { hidden, response: await post(visitor, path, { ...hidden, ...typed }) };
}

it("W151 runPlannerWeb: 2030-07-01 is refused until midnight in Oslo, then saved, and there after a new start", async () => {
  const setup = await setUpStartup();
  setConfig(setup, "sync", "timezone", "Europe/Oslo");
  const clock = { now: Date.parse("2030-06-30T21:59:59.999Z") };
  const io = { now: () => clock.now };
  const run = await startReady(setup, io);
  const visitor = await logIn(newestLink(run));

  const added = await submit(visitor, NEW_FUND, { name: "Example fund A", group: "" });
  expect(added.response.status).toBe(303);
  const id = added.hidden.fund_id ?? "";
  const path = formPath("purchase", id);
  const typed = { day: "2030-07-01", amount: "500" };
  const early = await submit(visitor, path, typed);
  expect(early.response.status).toBe(422);
  expect(messagesOn(parsePage(early.response.body))).toEqual([MESSAGES.future]);
  clock.now += 1;
  expect((await submit(visitor, path, typed)).response.status).toBe(303);
  expect(await run.stop()).toBe(0);

  const again = await logIn(newestLink(await startReady(setup, io)));
  const { rows } = tableOf(await getPage(again, fundPath(id)), "Movements");
  expect(rows.map((row) => row.slice(0, 3))).toEqual([["2030-07-01", "Purchase", kr(50_000)]]);
}, 30_000);
