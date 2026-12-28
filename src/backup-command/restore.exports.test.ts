// T121 restore command: the signatures of its two exports (src/backup-command/SPEC.md § Restore command; criterion BR1).
// The list of exports and the imports of the module are in backup-command.exports.test.ts. That package.json and main.ts
// do not change is not a test here: no change in src/ could make a test of package.json fail, and the tests of main.ts
// are those of BE1 to BE12.
import { describe, expect, expectTypeOf, it } from "vitest";
import { type RestoreCommandIo, runRestoreCommand } from "./index.js";

describe("BR1 exports", () => {
  it("runRestoreCommand and RestoreCommandIo have the SPEC's types (type checker)", () => {
    expect(typeof runRestoreCommand).toBe("function");
    expectTypeOf(runRestoreCommand).toEqualTypeOf<(io: RestoreCommandIo) => Promise<0 | 1 | 2>>();
    expectTypeOf<RestoreCommandIo>().toEqualTypeOf<{
      readonly args: readonly string[];
      readonly env: Readonly<Record<string, string | undefined>>;
      readonly repoDir: string;
      readonly out: (line: string) => void;
      readonly err: (line: string) => void;
    }>();
  });
});
