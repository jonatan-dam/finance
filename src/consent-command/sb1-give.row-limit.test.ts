// T201 consent command: `give` on the SB1 route does not read the row limit (src/adapters/sb1/SPEC.md § Cut lists,
// acceptance criterion CL8). That the facts of the setup have no row limit at all is the case in every other test of
// `give`; that a needed fact still stops it is W14. All data is synthetic.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { OPTIONS, ROW_LIMIT_KEY } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addressOf, giveWorld, runGive } from "../../tests/helpers/consent-sb1-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

describe("CL8 give and the row limit", () => {
  it.each(["unknown", "0", "1.5", "many"])(
    "with the row limit %s it shows an address and the login is saved",
    async (value) => {
      const w = await giveWorld({ readerFacts: { [ROW_LIMIT_KEY]: value } });
      const ran = await runGive(w);
      expect(addressOf(ran).startsWith(`${OPTIONS.authorizeUrl}?`)).toBe(true);
      expect(ran.code).toBe(0);
      expect(ran.err.join("\n")).not.toContain("row_limit");
    },
  );
});
