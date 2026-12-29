// T164 loan command, `payments`: what no line may hold (src/loan-command/SPEC.md § Privacy of `payments`; criterion LY11).
// Each example runs with a marker in every private text: the ids, descriptions and fields of the records, the account ids
// and the three matchers. Its lines must be exactly those of the example. `pay` also looks for the markers in the nicknames
// and in the paths. LY11 with an unexpected error is in payments.calls.test.ts.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL,
  build,
  EXAMPLES,
  marked,
  pay,
  PLAIN,
  PRIVATE,
  shows,
} from "../../tests/helpers/loan-payments.js";

afterEach(removeTempDirs);

const MARKERS = Object.values(PRIVATE);

describe("LY11 no private text is in a line", () => {
  it.each(EXAMPLES)(
    "$name with markers gives exactly its lines, with both forms",
    async ({ world, code, plain, all }) => {
      const hidden = marked(world);
      // Every marker is in the world, so that a line could hold it; V4 has no records.
      const text = JSON.stringify(hidden);
      const hasRecords = Object.values(hidden.accounts).some(({ records = [] }) => records.length);
      for (const marker of hasRecords ? MARKERS : [PRIVATE.account, PRIVATE.payee, PRIVATE.kid])
        expect(text).toContain(marker);
      const setup = await build(hidden);
      expect(readFileSync(setup.configPath, "utf8")).toContain("NICKMARK");

      const short = await pay(setup, PLAIN, { secret: MARKERS });
      const long = await pay(setup, ALL, { secret: MARKERS });
      expect(short).toMatchObject(shows(code, ...plain));
      expect(long).toMatchObject(shows(code, ...all));
      // No rate and no id of a fact; the reason `no-rate` is allowed.
      for (const line of [...short.out, ...long.out]) expect(line).not.toMatch(/%|example\./);
    },
  );
});
