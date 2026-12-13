// T021 Enable Banking adapter: no secret in a log entry or an error (SPEC.md § Request signing,
// § Errors, § Invariants; acceptance criterion A17; synthetic example X25). Every scenario uses
// distinctive synthetic values: session id, authorization code, state, account uid, continuation
// key and response-body text. After each scenario, no log entry and no returned error may contain any
// of them, nor any JWT sent or signature made during the scenario.
// A body's `error` field is the one part of a body an error may carry (A14), so the secret body text
// sits in the other fields (`message`, `detail`, `code`) and in bodies that are not JSON.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bearer,
  harness,
  item,
  page,
  reply,
  transport,
  WINDOW,
  type Harness,
  type Reply,
} from "../../../tests/helpers/enable-banking.js";
import type { AccountFetch, EbResult } from "./index.js";

const SESSION = "SESSION-SYNTH-SECRET";
const CODE = "CODE-SYNTH-SECRET";
const STATE = "STATE-SYNTH-SECRET";
const UID = "uid-synth-1";
const BODY = "BODY-SYNTH-SECRET";
const KEY = "KEY-SYNTH-SECRET";

const LINKS = [
  { accountId: "acc-001", uid: UID },
  { accountId: "acc-002", uid: "uid-synth-2" },
];
const TX = `GET /accounts/${UID}/transactions`;
const BAL = `GET /accounts/${UID}/balances`;
const TX2 = "GET /accounts/uid-synth-2/transactions";
const BAL2 = "GET /accounts/uid-synth-2/balances";
const SESSION_PATH = `/sessions/${SESSION}`;

/** A JSON error body whose code is harmless and whose other fields hold the secret text. */
function secretBody(status: number, error = "SYN_OTHER"): Reply {
  return reply(status, { error, message: BODY, detail: `${BODY} detail`, code: BODY });
}
const NOT_JSON = (status: number): Reply => reply(status, `<html>${BODY}</html>`);
const SHAPE = reply(200, { unexpected: BODY, session_id: SESSION });
const BALANCES = reply(200, { balances: [{ balance_type: BODY }] });
const PAGE_END = reply(200, page([item({ entry_reference: BODY })], null));
const keyed = (key: string): Reply => reply(200, page([item({ entry_reference: BODY })], key));

type Scenario = {
  name: string;
  script: (h: Harness) => void;
  run: (h: Harness) => Promise<readonly EbResult<unknown>[]>;
};

const fetchBoth = async (h: Harness): Promise<EbResult<unknown>[]> =>
  (await h.adapter.fetchAccounts(LINKS, WINDOW)).flatMap((f: AccountFetch) => [
    f.transactions,
    f.balances,
  ]);

const start = (h: Harness) =>
  h.adapter
    .startAuthorization({
      aspsp: { name: "Example Bank", country: "NO" },
      validUntil: new Date("2026-05-30T10:00:00Z"),
      redirectUrl: "https://app.example/consent/callback",
      state: STATE,
    })
    .then((r) => [r]);
const complete = (h: Harness, expectedState = STATE) =>
  h.adapter.completeAuthorization({ code: CODE, state: STATE, expectedState }).then((r) => [r]);
const status = (h: Harness) => h.adapter.sessionStatus(SESSION).then((r) => [r]);
const revoke = (h: Harness) => h.adapter.revokeSession(SESSION).then((r) => [r]);

const SCENARIOS: Scenario[] = [
  // consent
  {
    name: "startAuthorization: 400 with a body",
    script: (h) => void h.http.on("POST /auth", secretBody(400)),
    run: start,
  },
  {
    name: "startAuthorization: 200 without url",
    script: (h) => void h.http.on("POST /auth", SHAPE),
    run: start,
  },
  {
    name: "startAuthorization: 200 not JSON",
    script: (h) => void h.http.on("POST /auth", NOT_JSON(200)),
    run: start,
  },
  {
    name: "startAuthorization: 500",
    script: (h) => void h.http.on("POST /auth", NOT_JSON(500)),
    run: start,
  },
  {
    name: "startAuthorization: success",
    script: (h) =>
      void h.http.on(
        "POST /auth",
        reply(200, { url: "https://bank.example/authorize", note: BODY }),
      ),
    run: start,
  },
  {
    name: "completeAuthorization: state mismatch",
    script: () => undefined,
    run: (h) => complete(h, `${STATE}-OTHER`),
  },
  {
    name: "completeAuthorization: 400 with a body",
    script: (h) => void h.http.on("POST /sessions", secretBody(400)),
    run: (h) => complete(h),
  },
  {
    name: "completeAuthorization: 401 consent-expired code",
    script: (h) => void h.http.on("POST /sessions", secretBody(401, "SYN_EXPIRED")),
    run: (h) => complete(h),
  },
  {
    name: "completeAuthorization: 200 without access.valid_until, with uids",
    script: (h) =>
      void h.http.on(
        "POST /sessions",
        reply(200, {
          session_id: SESSION,
          accounts: [{ uid: UID, currency: "NOK" }],
          message: BODY,
        }),
      ),
    run: (h) => complete(h),
  },
  {
    name: "completeAuthorization: transport failure",
    script: (h) => void h.http.on("POST /sessions", transport("network")),
    run: (h) => complete(h),
  },
  {
    name: "completeAuthorization: success",
    script: (h) =>
      void h.http.on(
        "POST /sessions",
        reply(200, {
          session_id: SESSION,
          access: { valid_until: "2026-05-30T10:00:00Z" },
          accounts: [{ uid: UID, currency: "NOK" }, { currency: "NOK" }],
        }),
      ),
    run: (h) => complete(h),
  },
  // session status and revoke
  {
    name: "sessionStatus: 404 with a body",
    script: (h) => void h.http.on(`GET ${SESSION_PATH}`, secretBody(404)),
    run: status,
  },
  {
    name: "sessionStatus: 401 consent-expired",
    script: (h) => void h.http.on(`GET ${SESSION_PATH}`, secretBody(401, "SYN_EXPIRED")),
    run: status,
  },
  {
    name: "sessionStatus: 429 rate-limited",
    script: (h) => void h.http.on(`GET ${SESSION_PATH}`, secretBody(429, "SYN_LIMIT")),
    run: status,
  },
  {
    name: "sessionStatus: 503 until retries run out",
    script: (h) =>
      void h.http.on(`GET ${SESSION_PATH}`, NOT_JSON(503), NOT_JSON(503), NOT_JSON(503)),
    run: status,
  },
  {
    name: "sessionStatus: timeouts until retries run out",
    script: (h) =>
      void h.http.on(
        `GET ${SESSION_PATH}`,
        transport("timeout"),
        transport("timeout"),
        transport("timeout"),
      ),
    run: status,
  },
  {
    name: "sessionStatus: 200 without status",
    script: (h) => void h.http.on(`GET ${SESSION_PATH}`, SHAPE),
    run: status,
  },
  {
    name: "sessionStatus: 200 not JSON",
    script: (h) => void h.http.on(`GET ${SESSION_PATH}`, NOT_JSON(200)),
    run: status,
  },
  {
    name: "sessionStatus: success",
    script: (h) =>
      void h.http.on(
        `GET ${SESSION_PATH}`,
        reply(200, {
          status: "AUTHORIZED",
          access: { valid_until: "2026-05-30T10:00:00Z" },
          note: BODY,
        }),
      ),
    run: status,
  },
  {
    name: "revokeSession: 500 with a body",
    script: (h) => void h.http.on(`DELETE ${SESSION_PATH}`, secretBody(500)),
    run: revoke,
  },
  {
    name: "revokeSession: 400 not JSON",
    script: (h) => void h.http.on(`DELETE ${SESSION_PATH}`, NOT_JSON(400)),
    run: revoke,
  },
  {
    name: "revokeSession: success",
    script: (h) => void h.http.on(`DELETE ${SESSION_PATH}`, reply(200, {})),
    run: revoke,
  },
  // fetching
  {
    name: "fetchAccounts: client-error, then a body that is not JSON",
    script: (h) =>
      void h.http
        .on(TX, secretBody(404))
        .on(BAL, NOT_JSON(200))
        .on(TX2, PAGE_END)
        .on(BAL2, BALANCES),
    run: fetchBoth,
  },
  {
    name: "fetchAccounts: 4xx not JSON, then a balances shape error",
    script: (h) =>
      void h.http.on(TX, NOT_JSON(400)).on(BAL, SHAPE).on(TX2, PAGE_END).on(BAL2, BALANCES),
    run: fetchBoth,
  },
  {
    name: "fetchAccounts: rate-limited by code, with a retry-after header",
    script: (h) =>
      void h.http
        .on(TX, reply(400, { error: "SYN_LIMIT", message: BODY }, { "retry-after": "120" }))
        .on(BAL, secretBody(429))
        .on(TX2, PAGE_END)
        .on(BAL2, BALANCES),
    run: fetchBoth,
  },
  {
    name: "fetchAccounts: consent-expired stops the rest",
    script: (h) => void h.http.on(TX, secretBody(401, "SYN_EXPIRED")),
    run: fetchBoth,
  },
  {
    name: "fetchAccounts: 5xx and transport failures until retries run out",
    script: (h) =>
      void h.http
        .on(TX, NOT_JSON(503), NOT_JSON(502), NOT_JSON(500))
        .on(BAL, transport("network"), transport("timeout"), transport("network"))
        .on(TX2, PAGE_END)
        .on(BAL2, BALANCES),
    run: fetchBoth,
  },
  {
    name: "fetchAccounts: a repeated continuation key (pagination-loop)",
    script: (h) =>
      void h.http
        .on(TX, keyed(KEY), keyed(KEY))
        .on(BAL, BALANCES)
        .on(TX2, PAGE_END)
        .on(BAL2, BALANCES),
    run: fetchBoth,
  },
  {
    name: "fetchAccounts: more pages than maxPages (pagination-limit)",
    script: (h) =>
      void h.http
        .on(TX, keyed(`${KEY}-1`), keyed(`${KEY}-2`), keyed(`${KEY}-3`), keyed(`${KEY}-4`))
        .on(BAL, BALANCES)
        .on(TX2, PAGE_END)
        .on(BAL2, BALANCES),
    run: fetchBoth,
  },
  {
    name: "fetchAccounts: a window with from after to (invalid-window)",
    script: () => undefined,
    run: async (h) =>
      (await h.adapter.fetchAccounts(LINKS, { from: WINDOW.to, to: WINDOW.from })).flatMap((f) => [
        f.transactions,
        f.balances,
      ]),
  },
  {
    name: "fetchAccounts: success over two pages",
    script: (h) =>
      void h.http
        .on(TX, keyed(KEY), PAGE_END)
        .on(BAL, BALANCES)
        .on(TX2, PAGE_END)
        .on(BAL2, BALANCES),
    run: fetchBoth,
  },
];

/** Every secret of a scenario: the fixed values plus each JWT sent and each signature made. */
function secretsOf(h: Harness): string[] {
  const tokens = h.http.requests.map(bearer);
  return [SESSION, CODE, STATE, UID, BODY, KEY, ...tokens, ...h.signer.signatures].filter(
    (s) => s !== "",
  );
}

describe("A17 / X25 no log entry and no returned error contains a secret", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, async () => {
      const h = harness();
      scenario.script(h);
      const results = await scenario.run(h);
      const errors = results.flatMap((r) => (r.ok ? [] : [r.error]));
      const errorText = JSON.stringify(errors);
      const logText = JSON.stringify(h.logs);
      for (const secret of secretsOf(h)) {
        expect(errorText.includes(secret), `error contains ${secret.slice(0, 24)}…`).toBe(false);
        expect(logText.includes(secret), `log contains ${secret.slice(0, 24)}…`).toBe(false);
      }
    });
  }

  it("the scenarios cover every error kind of the I/O part", async () => {
    const kinds = new Set<string>();
    for (const scenario of SCENARIOS) {
      const h = harness();
      scenario.script(h);
      for (const r of await scenario.run(h)) if (!r.ok) kinds.add(r.error.kind);
    }
    expect([...kinds].sort()).toEqual(
      [
        "client-error",
        "consent-expired",
        "invalid-response",
        "invalid-window",
        "network",
        "pagination-limit",
        "pagination-loop",
        "rate-limited",
        "server-error",
        "state-mismatch",
      ].sort(),
    );
  });

  it("a log entry's path template never holds the uid or the session id", async () => {
    const h = harness();
    h.http.on(TX, PAGE_END).on(BAL, BALANCES).on(`GET ${SESSION_PATH}`, secretBody(404));
    await h.adapter.fetchAccounts([LINKS[0] ?? { accountId: "acc-001", uid: UID }], WINDOW);
    await h.adapter.sessionStatus(SESSION);
    for (const entry of h.logs) {
      expect(entry.pathTemplate).not.toContain(UID);
      expect(entry.pathTemplate).not.toContain(SESSION);
      expect(Object.keys(entry).sort()).toEqual([
        "attempt",
        "method",
        "op",
        "pathTemplate",
        "status",
      ]);
    }
  });
});
