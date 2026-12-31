// T178 consent command: secrecy of the runs W1 to W17, R20 and R21 (src/consent-command/SPEC.md SL12). Every token, code,
// state, client id and secret, claim, account key, match key, name, number end and text of the bank is a marker. `runGive`
// and `runSb1` (tests/helpers) check every line, prompt and file of the store directory after each run.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type ExampleName,
  examples,
  MARKED_GIVE,
  runExample,
} from "../../tests/helpers/consent-sb1-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

describe("SL12 no line and no file holds a marker, and names are in prompts only", () => {
  const names = Object.keys(examples()) as ExampleName[];

  for (const name of names.filter((n) => n.startsWith("W")))
    it(`${name} with markers`, async () => {
      const { ran } = await runExample(name, MARKED_GIVE);
      const questions = ran.prompts.filter((prompt) => prompt.startsWith("account "));
      for (const prompt of questions) expect(prompt).toContain(MARKED_GIVE.names[0].slice(0, -1));
    });

  it("R20 and R21 with markers", async () => {
    await runExample("R20", MARKED_GIVE);
    await runExample("R21", MARKED_GIVE);
  });
});
