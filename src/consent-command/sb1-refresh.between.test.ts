// T178 consent command: two results of `refreshSb1Access` that § Getting an access token now states (src/consent-command/SPEC.md,
// examples F16 to F18, SL16). The code of T155 gives them already. Every value is synthetic.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accessWorld,
  CLAIM_END,
  docA,
  END,
  newAnswer,
  plain,
  refusal,
  refused,
  revokedAccess,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

describe("SL16 refresh, two results", () => {
  const conflict = refused({ kind: "conflict" });
  const failed = refused({
    kind: "refresh-failed",
    cause: { kind: "server-error", status: 503, attempts: 1 },
  });
  for (const [what, answer, result] of [
    ["after a grant", newAnswer(), conflict],
    ["after a refusal", refusal(), conflict],
    ["after another error", reply(503), failed],
  ] as const)
    it(`F16 a document of the other route during the request, ${what}: no save and no wait`, async () => {
      const w = await accessWorld();
      w.answers = [answer];
      w.onRequest = () => w.saveAsOther(docD());
      expect(plain(await w.refresh())).toEqual(result);
      expect(w.stored()).toEqual(docD());
      expect(w.sleeps).toEqual([]);
      // Only the claim.
      expect(w.saves).toHaveLength(1);
    });

  it("F17 a refusal that cannot be saved is still a refusal, also when no document can be read", async () => {
    for (const isReadable of [true, false]) {
      const w = await accessWorld();
      w.answers = [refusal()];
      w.failSave = (n) => (n === 1 ? null : "storage");
      let sent = false;
      w.onRequest = () => {
        sent = true;
      };
      const { consents } = w.deps();
      const get: typeof consents.get = (bankId) =>
        sent && !isReadable
          ? Promise.resolve({ ok: false, error: { kind: "storage" } })
          : consents.get(bankId);
      const over = { consents: { ...consents, get } };
      expect(plain(await w.refresh("a", over))).toEqual(refused({ kind: "consent-expired" }));
      const claim = w.randoms[0]?.hex ?? "";
      expect(w.stored()).toEqual(docA({}, { refreshing: { claim, until: CLAIM_END } }));
      expect(w.sleeps).toEqual([]);
    }
  });

  it("F18 a refusal after a revoke is a conflict, also when it cannot be saved", async () => {
    const w = await accessWorld();
    w.answers = [refusal()];
    w.failSave = (n) => (n === 1 ? null : "storage");
    w.onRequest = () => w.saveAsOther(revokedAccess(END));
    expect(plain(await w.refresh())).toEqual(conflict);
    expect(w.stored()).toEqual(revokedAccess(END));
  });
});
