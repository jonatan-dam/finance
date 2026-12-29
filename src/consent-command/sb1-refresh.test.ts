// T155 consent command: the steps of refreshSb1Access beyond the examples (src/consent-command/SPEC.md § Getting an
// access token and § Details of the stored access, "Refresh"; acceptance criteria SL4, SL5 and SL6). The real
// adapter runs on a fake bank, and two stores are open on one file. The examples are in sb1-refresh.examples.test.ts.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccessDoc,
  type AccessWorld,
  accessWorld,
  CLAIM_END,
  docA,
  END,
  granted,
  ID,
  newAnswer,
  NOW,
  OTHER_CLAIM,
  plain,
  refusal,
  refused,
  revokedAccess,
  SB1_BANK,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1Login, Sb1LoginError } from "../adapters/sb1/index.js";
import { refreshSb1Access } from "./index.js";

installGuards();

const F1 = granted(ID);
const SERVER_ERROR = refused({
  kind: "refresh-failed",
  cause: { kind: "server-error", status: 503, attempts: 1 },
});
const claimOf = (w: AccessWorld): string => w.saves[0]?.document.refreshing?.claim ?? "";
/** `A` with the claim of the first save, made at NOW. */
const claimedA = (w: AccessWorld) =>
  docA({}, { refreshing: { claim: claimOf(w), until: CLAIM_END } });
const otherClaim = (until: string) => ({ refreshing: { claim: OTHER_CLAIM, until } });

/** Nothing was sent or saved, and the store holds the same as before. */
function expectUntouched(w: AccessWorld, document: unknown, revision = 1): void {
  expect(w.requests).toEqual([]);
  expect(w.stored()).toStrictEqual(document);
  expect(w.revision()).toBe(revision);
}

/** A stand-in for the adapter's login. */
const loginThat = (refreshTokens: Sb1Login["refreshTokens"]) => ({ login: { refreshTokens } });

describe("SL4 the claim and the request", () => {
  it("at the moment of the request the stored document has the claim and still the token that is sent", async () => {
    const w = await accessWorld();
    let atRequest: unknown = null;
    w.onRequest = () => {
      atRequest = w.stored();
    };
    expect(plain(await w.refresh())).toStrictEqual(F1);
    expect(claimOf(w)).toMatch(/^[0-9a-f]{32}$/);
    expect(atRequest).toStrictEqual(claimedA(w));
    expect(w.requests).toHaveLength(1);
    expect(new URLSearchParams(w.requests[0]?.body ?? "").get("refresh_token")).toBe("RT-1");
    expect(w.stored()).toStrictEqual(docA({ refreshToken: "RT-2" }));
  });

  it("the claim is one of two texts of 16 random bytes, and a new id is the other one", async () => {
    const w = await accessWorld({ options: { refreshRollsForward: true } });
    const result = await w.refresh();
    if (!result.ok) throw new Error(result.error.kind);
    expect(w.randoms.map(({ count }) => count)).toEqual([16, 16]);
    expect([claimOf(w), result.value.consent.id].sort()).toEqual(
      w.randoms.map(({ hex }) => hex).sort(),
    );
  });

  it("the adapter is called once, with the stored token and the stored end only", async () => {
    const w = await accessWorld();
    const calls: unknown[] = [];
    const over = loginThat((req) => {
      calls.push(req);
      return Promise.resolve({ ok: false, error: { kind: "consent-expired" } });
    });
    await w.refresh("a", over);
    expect(calls).toStrictEqual([{ refreshToken: "RT-1", refreshTokenUntil: new Date(END) }]);
  });

  it("the access token is given out only once the new refresh token is stored, also when it stayed the same", async () => {
    for (const [answer, token] of [
      [newAnswer(), "RT-2"],
      [newAnswer(undefined, { refresh_token: "RT-1" }), "RT-1"],
    ] as const) {
      const w = await accessWorld();
      w.answers = [answer];
      expect(plain(await w.refresh()), token).toStrictEqual(F1);
      expect(w.saves, token).toHaveLength(2);
      expect(w.stored(), token).toStrictEqual(docA({ refreshToken: token }));
    }
  });

  it("a claim of another process: it still counts exactly 660000 ms ahead, and not one more", async () => {
    for (const [until, result, requests] of [
      [CLAIM_END, refused({ kind: "busy" }), 0],
      ["2026-03-11T10:11:00.001Z", F1, 1],
      ["2026-03-11T10:00:00.001Z", refused({ kind: "busy" }), 0],
      [NOW, F1, 1],
    ] as const) {
      const w = await accessWorld({ document: docA({}, otherClaim(until)) });
      expect(plain(await w.refresh()), until).toStrictEqual(result);
      expect(w.requests, until).toHaveLength(requests);
    }
  });

  it("the end is over at validUntil itself, not a millisecond before", async () => {
    const w = await accessWorld({ at: "2026-03-21T09:59:59.999Z" });
    expect(plain(await w.refresh())).toStrictEqual(
      granted(ID, END, "AT-2", "2026-03-21T10:04:59.999Z"),
    );
  });
});

describe("SL4 what a change drops", () => {
  const PAST = "2026-03-11T09:59:59.999Z";
  const LATER = "2026-03-11T10:00:00.001Z";

  it("the claim drops the entries of mayBeOpen that are not after now, and keeps the others", async () => {
    const w = await accessWorld({ document: docA({}, { mayBeOpen: [PAST, LATER, NOW, LATER] }) });
    await w.refresh();
    expect(w.saves[0]?.document.mayBeOpen).toEqual([LATER, LATER]);
    expect(w.stored()).toStrictEqual(docA({ refreshToken: "RT-2" }, { mayBeOpen: [LATER, LATER] }));
  });

  it("unlinked is dropped when its end is not after now, and kept a millisecond before that", async () => {
    for (const [validUntil, kept] of [
      [NOW, false],
      [LATER, true],
    ] as const) {
      const unlinked = { refreshToken: "RT-7", validUntil };
      const w = await accessWorld({ document: docA({}, { unlinked }) });
      await w.refresh();
      expect(w.saves[0]?.document.unlinked, validUntil).toEqual(kept ? unlinked : null);
      expect(w.stored(), validUntil).toStrictEqual(
        docA({ refreshToken: "RT-2" }, { unlinked: kept ? unlinked : null }),
      );
    }
  });

  it("the save after the request drops what has ended during the request", async () => {
    const w = await accessWorld({ document: docA({}, { mayBeOpen: [LATER] }) });
    w.answers = [reply(503)];
    w.onRequest = () => {
      w.clock.at = LATER;
    };
    expect(await w.refresh()).toStrictEqual(SERVER_ERROR);
    expect(w.stored()).toStrictEqual(docA());
  });

  it("a refusal before the request saves nothing, so it drops nothing", async () => {
    const document = docA({ refreshToken: null }, { mayBeOpen: [PAST] });
    const w = await accessWorld({ document });
    expect(await w.refresh()).toStrictEqual(refused({ kind: "consent-expired" }));
    expectUntouched(w, document);
  });
});

describe("SL5 refusals before the request", () => {
  it("the checks are made in their order: no consent, another id, the end, the claim", async () => {
    const other = "b".repeat(32);
    const busy = otherClaim(CLAIM_END);
    const cases: readonly [string, object, string, Parameters<typeof refused>[0]["kind"]][] = [
      ["current null, another id", revokedAccess(END), other, "no-consent"],
      ["another id, refused token, claim", docA({ refreshToken: null }, busy), other, "conflict"],
      ["refused token, claim", docA({ refreshToken: null }, busy), ID, "consent-expired"],
      ["passed end, claim", docA({ validUntil: NOW }, busy), ID, "consent-expired"],
      ["claim", docA({}, busy), ID, "busy"],
      ["empty document of an aggregator bank", emptyDoc(), ID, "no-consent"],
    ];
    for (const [name, document, id, kind] of cases) {
      const w = await accessWorld({ document });
      expect(await w.refresh("a", {}, id), name).toStrictEqual({ ok: false, error: { kind } });
      expect(w.saves, name).toEqual([]);
      expectUntouched(w, document);
    }
  });

  it("a document that is not valid gives stored-invalid, for either route, and stays as it is", async () => {
    for (const document of [
      { ...docA(), extra: 1 },
      docA({ id: "x" }),
      { ...emptyDoc(), extra: 1 },
    ]) {
      const w = await accessWorld({ document });
      expect(await w.refresh()).toStrictEqual(refused({ kind: "stored-invalid" }));
      expectUntouched(w, document);
    }
  });

  it("a closed store, a wrong bank id, and a store that throws give storage, without a request", async () => {
    const w = await accessWorld();
    const storage = refused({ kind: "storage" });
    expect(await refreshSb1Access(w.deps(), "Bank-A", ID)).toStrictEqual(storage);
    const { consents } = w.deps();
    const boom = () => Promise.reject(new Error("synthetic"));
    expect(await w.refresh("a", { consents: { ...consents, get: boom } })).toStrictEqual(storage);
    expect(await w.refresh("a", { consents: { ...consents, save: boom } })).toStrictEqual(storage);
    expectUntouched(w, docA());
    w.stores.a.close();
    expect(await w.refresh("a")).toStrictEqual(storage);
    expect(w.requests).toEqual([]);
  });

  it("a claim that cannot be saved gives storage at once, without a request or a wait", async () => {
    const w = await accessWorld();
    w.failSave = () => "storage";
    expect(await w.refresh()).toStrictEqual(refused({ kind: "storage" }));
    expect(w.saves).toHaveLength(1);
    expect(w.sleeps).toEqual([]);
    expectUntouched(w, docA());
  });
});

describe("SL5 random bytes of another length, and exceptions", () => {
  for (const which of [1, 2])
    it(`call ${String(which)} of randomBytes gives none, 15 or 17 bytes: the promise rejects, and nothing is saved or sent`, async () => {
      for (const length of [0, 15, 17]) {
        const w = await accessWorld();
        let calls = 0;
        const randomBytes = (count: number) => {
          calls += 1;
          return new Uint8Array(calls === which ? length : count).fill(calls);
        };
        await expect(w.refresh("a", { randomBytes })).rejects.toThrow();
        expect(calls).toBeGreaterThanOrEqual(which);
        expect(w.saves).toEqual([]);
        expectUntouched(w, docA());
      }
    });

  it("an exception of randomBytes or of the first now is passed on, and nothing is saved or sent", async () => {
    const boom = new Error("synthetic");
    const throws = () => {
      throw boom;
    };
    for (const over of [{ randomBytes: throws }, { now: throws }]) {
      const w = await accessWorld();
      await expect(w.refresh("a", over)).rejects.toBe(boom);
      expectUntouched(w, docA());
    }
  });

  it("when login throws, the promise rejects with it and the stored document is A with the claim", async () => {
    const boom = new Error("synthetic");
    const w = await accessWorld();
    const over = loginThat(() => Promise.reject(boom));
    await expect(w.refresh("a", over)).rejects.toBe(boom);
    expect(w.stored()).toStrictEqual(claimedA(w));
    expect(w.saves).toHaveLength(1);
  });

  it("an exception of now or sleep after the request is passed on, and the stored token stays", async () => {
    const boom = new Error("synthetic");
    const clock = await accessWorld();
    clock.onNow = (n) => {
      if (n > 1) throw boom;
    };
    await expect(clock.refresh()).rejects.toBe(boom);
    expect(clock.stored()).toStrictEqual(claimedA(clock));

    const wait = await accessWorld();
    wait.failSave = (n) => (n > 1 ? "storage" : null);
    wait.onSleep = () => {
      throw boom;
    };
    await expect(wait.refresh()).rejects.toBe(boom);
    expect(wait.stored()).toStrictEqual(claimedA(wait));
  });
});

describe("SL5 errors of the adapter", () => {
  it("state-mismatch and code-refused cannot come from a refresh: invalid-response shape", async () => {
    for (const kind of ["state-mismatch", "code-refused"] as const) {
      const w = await accessWorld();
      const over = loginThat(() => Promise.resolve({ ok: false, error: { kind } }));
      expect(await w.refresh("a", over), kind).toStrictEqual(
        refused({ kind: "refresh-failed", cause: { kind: "invalid-response", detail: "shape" } }),
      );
      expect(w.stored(), kind).toStrictEqual(docA());
    }
  });

  it("the cause has only the keys of its type", async () => {
    const causes: readonly Exclude<
      Sb1LoginError,
      { kind: "state-mismatch" | "code-refused" | "consent-expired" }
    >[] = [
      { kind: "rate-limited", retryAfterSeconds: null },
      { kind: "client-error", status: 401, code: "invalid_client" },
      { kind: "server-error", status: 502, attempts: 1 },
      { kind: "network", cause: "network", attempts: 1 },
      { kind: "invalid-response", detail: "json" },
    ];
    for (const cause of causes) {
      const w = await accessWorld();
      const error = { ...cause, body: "marker-cause" };
      const result = await w.refresh(
        "a",
        loginThat(() => Promise.resolve({ ok: false, error })),
      );
      expect(result).toStrictEqual(refused({ kind: "refresh-failed", cause }));
      expect(w.stored()).toStrictEqual(docA());
    }
  });

  it("an access is printed without its token", async () => {
    const w = await accessWorld();
    const result = await w.refresh();
    expect(plain(result)).toStrictEqual(F1);
    const text = inspect(result, { depth: null, showHidden: true }) + JSON.stringify(result);
    for (const token of ["AT-2", "RT-1", "RT-2"]) expect(text).not.toContain(token);
  });

  it("after an error the claim is removed with one try, and a failure of that try changes no result", async () => {
    for (const [answer, expected] of [
      [reply(503), SERVER_ERROR],
      [refusal(), refused({ kind: "consent-expired" })],
    ] as const) {
      const w = await accessWorld();
      w.answers = [answer];
      w.failSave = (n) => (n > 1 ? "storage" : null);
      expect(await w.refresh()).toStrictEqual(expected);
      expect(w.saves).toHaveLength(2);
      expect(w.sleeps).toEqual([]);
      expect(w.stored()).toStrictEqual(claimedA(w));
    }
  });
});

describe("SL6 the save after a grant", () => {
  it("fails four times and then succeeds: the access token, after four waits of a second", async () => {
    const w = await accessWorld();
    w.failSave = (n) => (n > 1 && n < 6 ? "storage" : null);
    expect(plain(await w.refresh())).toStrictEqual(F1);
    expect(w.sleeps).toEqual([1000, 1000, 1000, 1000]);
    expect(w.requests).toHaveLength(1);
    expect(w.stored()).toStrictEqual(docA({ refreshToken: "RT-2" }));
  });

  it("three conflicts of the revision are one failed change; it is made again after a second", async () => {
    const w = await accessWorld();
    w.failSave = (n) => (n > 1 && n < 5 ? "revision-conflict" : null);
    expect(plain(await w.refresh())).toStrictEqual(F1);
    expect(w.saves).toHaveLength(5);
    expect(w.sleeps).toEqual([1000]);
  });

  it("a change that conflicts all five times gives not-saved, after 15 tries to save", async () => {
    const w = await accessWorld();
    w.failSave = (n) => (n > 1 ? "revision-conflict" : null);
    expect(await w.refresh()).toStrictEqual(refused({ kind: "not-saved" }));
    expect(w.saves).toHaveLength(16);
    expect(w.sleeps).toEqual([1000, 1000, 1000, 1000]);
  });

  it("a revoke while it waits: conflict, and the end of the grant is noted once", async () => {
    const w = await accessWorld();
    w.failSave = (n) => (n === 2 ? "storage" : null);
    w.onSleep = () => w.saveAsOther(revokedAccess(END));
    expect(await w.refresh()).toStrictEqual(refused({ kind: "conflict" }));
    expect(w.stored()).toStrictEqual(revokedAccess(END, END));
  });

  it("the end of a grant for a revoked consent that cannot be noted gives not-saved", async () => {
    const w = await accessWorld();
    w.onRequest = () => w.saveAsOther(revokedAccess(END));
    w.failSave = (n) => (n > 1 ? "storage" : null);
    expect(await w.refresh()).toStrictEqual(refused({ kind: "not-saved" }));
    expect(w.stored()).toStrictEqual(revokedAccess(END));
    expect(w.sleeps).toEqual([1000, 1000, 1000, 1000]);
  });

  it("a stored document that has become invalid gives stored-invalid at once, and stays as it is", async () => {
    const w = await accessWorld();
    w.onRequest = () => w.saveAsOther({ route: "sb1" });
    expect(await w.refresh()).toStrictEqual(refused({ kind: "stored-invalid" }));
    expect(w.stored()).toStrictEqual({ route: "sb1" });
    expect(w.sleeps).toEqual([]);
  });

  it("a grant whose end has come is saved and given out; the next call gives consent-expired", async () => {
    const w = await accessWorld({ options: { refreshEndField: "syn_end" } });
    w.answers = [newAnswer(undefined, { syn_end: 0 })];
    expect(plain(await w.refresh())).toStrictEqual(granted(ID, NOW));
    expect(w.stored()).toStrictEqual(docA({ refreshToken: "RT-2", validUntil: NOW }));
    expect(await w.refresh()).toStrictEqual(refused({ kind: "consent-expired" }));
    expect(w.requests).toHaveLength(1);
  });

  it("an earlier end than the stored one is saved, and the id stays", async () => {
    const w = await accessWorld({
      options: { refreshEndField: "syn_end", refreshRollsForward: true },
    });
    w.answers = [newAnswer(undefined, { syn_end: 3600 })];
    const end = "2026-03-11T11:00:00.000Z";
    expect(plain(await w.refresh())).toStrictEqual(granted(ID, end));
    expect(w.stored()).toStrictEqual(docA({ refreshToken: "RT-2", validUntil: end }));
  });
});

/** The result and the stored document when `document` is saved during the request, at `at`. */
async function during(
  document: (w: AccessWorld) => object,
  answer = newAnswer(),
  at: string = NOW,
): Promise<{ w: AccessWorld; result: unknown; stored: unknown }> {
  const w = await accessWorld();
  w.answers = [answer];
  w.onRequest = async () => {
    w.clock.at = at;
    await w.saveAsOther(document(w));
  };
  const result = plain(await w.refresh());
  return { w, result, stored: w.stored() };
}

describe("SL6 another process saves during the request", () => {
  const CONFLICT = refused({ kind: "conflict" });
  const foreign = otherClaim("2026-03-11T10:22:00.000Z");

  it("a claim of another process stays: after a grant, a refusal and another error", async () => {
    const taken = () => docA({}, foreign);
    const grant = await during(taken, newAnswer(), CLAIM_END);
    expect(grant.result).toStrictEqual(F1);
    expect(grant.stored).toStrictEqual(docA({ refreshToken: "RT-2" }, foreign));

    const no = await during(taken, refusal(), CLAIM_END);
    expect(no.result).toStrictEqual(CONFLICT);
    expect(no.stored).toStrictEqual(taken());

    const error = await during(taken, reply(503), CLAIM_END);
    expect(error.result).toStrictEqual(SERVER_ERROR);
    expect(error.stored).toStrictEqual(taken());
  });

  it("a new login: a grant for the earlier one gives conflict, its end is noted, and the new token stays", async () => {
    const login: Partial<NonNullable<AccessDoc["current"]>> = {
      id: "b".repeat(32),
      refreshToken: "RT-9",
      validUntil: "2026-03-31T10:00:00.000Z",
    };
    const { result, stored } = await during(() => docA(login));
    expect(result).toStrictEqual(CONFLICT);
    expect(stored).toStrictEqual(docA(login, { mayBeOpen: [END] }));
  });

  it("the same token under another id is not the same: conflict, for a grant and for a refusal", async () => {
    const id = "b".repeat(32);
    const grant = await during(() => docA({ id }));
    expect(grant.result).toStrictEqual(CONFLICT);
    expect(grant.stored).toStrictEqual(docA({ id }, { mayBeOpen: [END] }));
    const no = await during(() => docA({ id }), refusal());
    expect(no.result).toStrictEqual(CONFLICT);
    expect(no.stored).toStrictEqual(docA({ id }));
  });

  it("a refusal when the token was replaced: conflict, only the own claim goes, and the new token stays", async () => {
    const { result, stored } = await during(
      (w) =>
        docA({ refreshToken: "RT-3" }, { refreshing: { claim: claimOf(w), until: CLAIM_END } }),
      refusal(),
    );
    expect(result).toStrictEqual(CONFLICT);
    expect(stored).toStrictEqual(docA({ refreshToken: "RT-3" }));
  });

  it("a grant when the token was replaced: the own claim goes, too", async () => {
    const { result, stored } = await during((w) =>
      docA({ refreshToken: "RT-3" }, { refreshing: { claim: claimOf(w), until: CLAIM_END } }),
    );
    expect(result).toStrictEqual(CONFLICT);
    expect(stored).toStrictEqual(docA({ refreshToken: "RT-3" }, { mayBeOpen: [END] }));
  });

  it("a refusal never makes validUntil later", async () => {
    const earlier = "2026-03-11T09:00:00.000Z";
    const { result, stored } = await during(
      (w) => docA({ validUntil: earlier }, { refreshing: { claim: claimOf(w), until: CLAIM_END } }),
      refusal(),
    );
    expect(result).toStrictEqual(refused({ kind: "consent-expired" }));
    expect(stored).toStrictEqual(docA({ validUntil: earlier, refreshToken: null }));
  });

  it("revoke --forget: conflict, and the empty document becomes one of this route with the end of the grant", async () => {
    const { result, stored } = await during(emptyDoc);
    expect(result).toStrictEqual(CONFLICT);
    expect(stored).toStrictEqual(revokedAccess(END));
  });

  it("the end of a grant that has come is not noted; a millisecond before, it is", async () => {
    for (const [at, mayBeOpen] of [
      [END, []],
      ["2026-03-21T09:59:59.999Z", [END]],
    ] as const) {
      const { result, stored } = await during(() => revokedAccess(), newAnswer(), at);
      expect(result, at).toStrictEqual(CONFLICT);
      expect(stored, at).toStrictEqual(revokedAccess(...mayBeOpen));
    }
  });

  it("a document of an aggregator bank: no access token, and the document is not changed", async () => {
    const other = {
      ...emptyDoc(),
      toEnd: [{ sessionId: "S-1", validUntil: "2026-05-30T10:00:00.000Z" }],
    };
    const { result, stored } = await during(() => other);
    expect(result).toMatchObject({ ok: false });
    expect(stored).toStrictEqual(other);
  });
});

describe("SL6 another process saves between the load and the save of the claim", () => {
  /** Saves `document(n)` through another store at the `n`th reading of the clock. The store saves it at once. */
  async function racing(document: (n: number) => object | null) {
    const w = await accessWorld();
    const saved: Promise<void>[] = [];
    let save = Promise.resolve();
    w.onNow = (n) => {
      const next = document(n);
      if (next !== null) saved.push((save = w.saveAsOther(next)));
    };
    const { consents } = w.deps();
    // The save of the refresh waits until the other process has saved.
    const result = await w.refresh("a", {
      consents: {
        ...consents,
        save: async (bankId, revision, doc) => {
          await save;
          return consents.save(bankId, revision, doc);
        },
      },
    });
    await Promise.all(saved);
    return { w, result: plain(result) };
  }

  it("the checks are made again on the newest document: a revoke gives no-consent", async () => {
    const { w, result } = await racing((n) => (n === 1 ? revokedAccess(END) : null));
    expect(result).toStrictEqual(refused({ kind: "no-consent" }));
    expectUntouched(w, revokedAccess(END), 2);
  });

  it("a claim of another process gives busy", async () => {
    const busy = docA({}, otherClaim(CLAIM_END));
    const { w, result } = await racing((n) => (n === 1 ? busy : null));
    expect(result).toStrictEqual(refused({ kind: "busy" }));
    expectUntouched(w, busy, 2);
  });

  it("two conflicts of the revision: the third try sends the token of the newest document", async () => {
    const { w, result } = await racing((n) =>
      n <= 2 ? docA({ refreshToken: `RT-N${String(n)}` }) : null,
    );
    expect(result).toStrictEqual(F1);
    expect(w.requests).toHaveLength(1);
    expect(new URLSearchParams(w.requests[0]?.body ?? "").get("refresh_token")).toBe("RT-N2");
    expect(w.stored()).toStrictEqual(docA({ refreshToken: "RT-2" }));
  });

  it("three conflicts of the revision give conflict, without a request or a fourth try", async () => {
    const { w, result } = await racing((n) => docA({ refreshToken: `RT-N${String(n)}` }));
    expect(result).toStrictEqual(refused({ kind: "conflict" }));
    expect(w.saves).toHaveLength(3);
    expect(w.sleeps).toEqual([]);
    expectUntouched(w, docA({ refreshToken: "RT-N3" }), 4);
  });
});

describe("SL6 a process ends after its claim", () => {
  it("another one gets busy, and once the claim has run out it sends the stored token", async () => {
    const w = await accessWorld();
    let sent = (): void => undefined;
    const isSent = new Promise<void>((resolve) => {
      sent = resolve;
    });
    // The process ends during its request: its answer never comes.
    void w.refresh(
      "a",
      loginThat(() => {
        sent();
        return new Promise(() => undefined);
      }),
    );
    await isSent;
    w.clock.at = "2026-03-11T10:10:59.999Z";
    expect(await w.refresh("b")).toStrictEqual(refused({ kind: "busy" }));
    expect(w.requests).toEqual([]);
    expect(w.stored()).toStrictEqual(claimedA(w));

    w.clock.at = CLAIM_END;
    expect(plain(await w.refresh("b"))).toStrictEqual(
      granted(ID, END, "AT-2", "2026-03-11T10:16:00.000Z"),
    );
    expect(w.requests).toHaveLength(1);
    expect(new URLSearchParams(w.requests[0]?.body ?? "").get("refresh_token")).toBe("RT-1");
    expect(w.stored()).toStrictEqual(docA({ refreshToken: "RT-2" }));
  });

  it("the document of another bank is never changed", async () => {
    const w = await accessWorld();
    await w.stores.b.consents.save("bank-b", 0, docA({ refreshToken: "RT-B" }));
    expect(plain(await w.refresh())).toStrictEqual(F1);
    expect(await w.stores.b.consents.get("bank-b")).toStrictEqual({
      ok: true,
      value: { revision: 1, document: docA({ refreshToken: "RT-B" }) },
    });
    expect(await w.stores.b.consents.bankIds()).toStrictEqual({
      ok: true,
      value: [SB1_BANK, "bank-b"],
    });
  });
});
