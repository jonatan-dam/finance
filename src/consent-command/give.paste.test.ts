// T074 consent command: the start of the authorisation, the bank's address and the pasted text
// (src/consent-command/SPEC.md § Give and renew, steps 1 to 3; acceptance criterion CC5).
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  adapterIn,
  ADDRESS,
  type Answer,
  BANK,
  give,
  good,
  NETWORK,
  NOT_CHANGED,
  OPEN_THIS,
  PASTE_PROMPT,
  REDIRECT,
  type Reply,
  refused,
  reply,
  STOPPED_BEFORE,
  TIMEOUT,
  world,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

const NO_CONSENT = [
  `${BANK}: no consent`,
  `${BANK}: acc-003 not linked`,
  `${BANK}: acc-004 not linked`,
];
const LINK_BOTH: readonly Answer[] = ["1", "1", "y"];
const notUsable = (rule: string): string => `the pasted text is not usable: ${rule}`;

type Make = (state: string) => string;
/** A paste made from the state of the attempt. */
const paste =
  (make: Make): Answer =>
  ({ state }) =>
    make(state);
/** The usual address with this text after it, so that it has exactly `length` characters. */
const ofLength =
  (length: number): Make =>
  (state) => {
    const text = `${REDIRECT}?state=${state}&code=c&more=`;
    return text + "x".repeat(length - text.length);
  };

describe("CC5 each rule of step 3 refuses a wrong text, and the next paste is asked for, hidden", () => {
  const wrong: readonly (readonly [string, string, Make])[] = [
    ["wrong-address", "an empty text", () => "  "],
    ["wrong-address", "a text that is not a URL", () => "synthetic"],
    ["wrong-address", "only the query", (s) => `?state=${s}&code=c`],
    ["wrong-address", "http", (s) => `http://app.example/consent/callback?state=${s}&code=c`],
    [
      "wrong-address",
      "another host",
      (s) => `https://app2.example/consent/callback?state=${s}&code=c`,
    ],
    [
      "wrong-address",
      "another port",
      (s) => `https://app.example:8443/consent/callback?state=${s}&code=c`,
    ],
    ["wrong-address", "another path", (s) => `https://app.example/consent?state=${s}&code=c`],
    ["wrong-address", "a slash after the path", (s) => `${REDIRECT}/?state=${s}&code=c`],
    [
      "wrong-address",
      "a user name",
      (s) => `https://u@app.example/consent/callback?state=${s}&code=c`,
    ],
    [
      "wrong-address",
      "a password",
      (s) => `https://:p@app.example/consent/callback?state=${s}&code=c`,
    ],
    ["wrong-address", "8193 characters", ofLength(8193)],
    ["other-attempt", "no state", () => `${REDIRECT}?code=c`],
    ["other-attempt", "an empty state", () => `${REDIRECT}?state=&code=c`],
    ["other-attempt", "another state", () => `${REDIRECT}?state=${"A".repeat(43)}&code=c`],
    ["other-attempt", "the state twice", (s) => `${REDIRECT}?state=${s}&state=${s}&code=c`],
    ["other-attempt", "the state in the fragment", (s) => `${REDIRECT}?code=c#state=${s}`],
    ["other-attempt", "an error with another state", () => `${REDIRECT}?state=other&error=x`],
    ["no-code", "no code", (s) => `${REDIRECT}?state=${s}`],
    ["no-code", "an empty code", (s) => `${REDIRECT}?state=${s}&code=`],
    ["no-code", "two codes", (s) => `${REDIRECT}?state=${s}&code=c&code=d`],
  ];
  for (const [rule, name, make] of wrong)
    it(`${rule}: ${name}`, async () => {
      const w = await world();
      const ran = await give(w, [paste(make), good, ...LINK_BOTH]);
      expect(ran.code).toBe(0);
      expect(ran.said).toEqual([notUsable(rule)]);
      expect(ran.asked.slice(0, 2).map(({ prompt, hidden }) => ({ prompt, hidden }))).toEqual([
        { prompt: PASTE_PROMPT, hidden: true },
        { prompt: PASTE_PROMPT, hidden: true },
      ]);
      expect(ran.asked.slice(2).map(({ hidden }) => hidden)).toEqual([false, false, false]);
    });

  it("the third text can still be the right one", async () => {
    const w = await world();
    const ran = await give(w, ["x", "x", good, ...LINK_BOTH]);
    expect(ran.code).toBe(0);
    expect(ran.said).toEqual([notUsable("wrong-address"), notUsable("wrong-address")]);
  });

  it("after the third unusable text there is no fourth question and no POST /sessions", async () => {
    const w = await world();
    const ran = await give(w, ["x", "x", "x"]);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual([...Array<string>(3).fill(notUsable("wrong-address")), NOT_CHANGED]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("not-approved ends the attempt at once, also with a code or with an empty error", async () => {
    for (const make of [
      (s: string) => `${REDIRECT}?state=${s}&error=access_denied`,
      (s: string) => `${REDIRECT}?state=${s}&error=`,
      (s: string) => `${REDIRECT}?error=x&code=c&state=${s}`,
    ]) {
      const w = await world();
      const ran = await give(w, [paste(make)]);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth"]);
      expect(ran.said).toEqual([notUsable("not-approved"), NOT_CHANGED]);
    }
  });

  it("not-approved after an unusable text ends the attempt too", async () => {
    const w = await world();
    const ran = await give(w, ["x", refused]);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([notUsable("wrong-address"), notUsable("not-approved"), NOT_CHANGED]);
  });

  it("null from ask ends the attempt before the exchange, at the first and at a later question", async () => {
    for (const answers of [[null], ["x", null]]) {
      const w = await world();
      const ran = await give(w, answers);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth"]);
      expect(ran.said.slice(-2)).toEqual([STOPPED_BEFORE, NOT_CHANGED]);
      expect(ran.doc).toEqual(emptyDoc());
    }
  });
});

describe("CC5 texts that are accepted, and the code that is exchanged", () => {
  const codeSent = async (make: Make, redirect = REDIRECT): Promise<unknown> => {
    const w = await world({ config: (doc) => (adapterIn(doc).redirect_url = redirect) });
    const ran = await give(w, [paste(make), ...LINK_BOTH]);
    expect(ran.code).toBe(0);
    expect(ran.said).toEqual([]);
    expect(JSON.parse(w.agg.requests[0]?.body ?? "")).toMatchObject({ redirect_url: redirect });
    return (JSON.parse(w.agg.requests[1]?.body ?? "") as { code: unknown }).code;
  };

  it("white space around it, another order, other parameters, a fragment and an encoded code", async () => {
    expect(await codeSent((s) => ` \t${REDIRECT}?state=${s}&code=c1\r\n`)).toBe("c1");
    expect(await codeSent((s) => `${REDIRECT}?x=1&code=c2&state=${s}&x=2#state=no`)).toBe("c2");
    expect(await codeSent((s) => `${REDIRECT}?state=${s}&code=a%2Bb%2Fc%3D`)).toBe("a+b/c=");
  });

  it("exactly 8192 characters", async () => {
    expect(ofLength(8192)("A".repeat(43))).toHaveLength(8192);
    expect(await codeSent(ofLength(8192))).toBe("c");
  });

  it("a redirect URL that has a query string of its own, with and without it in the paste", async () => {
    const own = "https://app.example/consent/callback?mystate=1&app=finance";
    expect(await codeSent((s) => `${own}&state=${s}&code=c3`, own)).toBe("c3");
    expect(await codeSent((s) => `${REDIRECT}?state=${s}&code=c4`, own)).toBe("c4");
  });
});

describe("CC5 the bank's address (step 2)", () => {
  const start = "https://bank.example/";
  it("is printed as URL.href before the first question, on its own line", async () => {
    for (const [given, shown] of [
      [ADDRESS, ADDRESS],
      ["https://bank.example", start],
      ["https://BANK.example/a\n\tb?c=\u001b[2J", "https://bank.example/ab?c=%1B[2J"],
      [start + "a".repeat(4096 - start.length), start + "a".repeat(4096 - start.length)],
    ] as const) {
      const w = await world();
      w.agg.address = given;
      const ran = await give(w, [refused]);
      const first = ran.timeline.filter((line) => !/^(call|err call) /.test(line)).slice(0, 3);
      expect(first).toEqual([`out ${OPEN_THIS}`, `out ${shown}`, `ask ${PASTE_PROMPT}`]);
    }
  });

  it("is refused and not printed when it breaks step 2: start failed, exit 2, no question", async () => {
    for (const address of [
      "http://bank.example/approve",
      "javascript:synthetic",
      "/approve",
      "",
      "https://user@bank.example/approve",
      "https://:pass@bank.example/approve",
      start + "a".repeat(4097 - start.length),
      // 4096 characters at most as text, but more once it is encoded.
      `${start}${"ø".repeat(1000)}`,
    ]) {
      const w = await world();
      w.agg.address = address;
      const ran = await give(w, []);
      expect(ran.code).toBe(2);
      expect(ran.out).toEqual(NO_CONSENT);
      expect(ran.said).toEqual([`${BANK}: start failed: invalid-response`, NOT_CHANGED]);
      expect(ran.calls).toEqual(["POST /auth"]);
      expect(ran.doc).toEqual(emptyDoc());
    }
  });
});

describe("CC5 an error of POST /auth", () => {
  const errors: readonly (readonly [string, Reply])[] = [
    ["client-error 400", reply(400, { error: "OTHER" })],
    ["client-error 302", reply(302)],
    ["server-error 500", reply(500)],
    ["rate-limited", reply(429)],
    ["rate-limited", reply(400, { error: "LIMIT_A" })],
    ["consent-expired", reply(403, { error: "GONE_A" })],
    ["network", NETWORK],
    ["network", TIMEOUT],
    ["invalid-response", reply(200, "not json")],
    ["invalid-response", reply(200, { other: 1 })],
  ];
  it("gives start failed with its kind, exit 2, and no question", async () => {
    for (const [kind, answer] of errors) {
      const w = await world();
      w.agg.on.auth = () => answer;
      const ran = await give(w, []);
      expect(ran.code).toBe(2);
      expect(ran.said).toEqual([`${BANK}: start failed: ${kind}`, NOT_CHANGED]);
      expect(ran.out).toEqual(NO_CONSENT);
      expect(ran.calls).toEqual(["POST /auth"]);
      expect(ran.doc).toEqual(emptyDoc());
    }
  });
});
