// T163 alerts, sending by e-mail: nothing of the input, the server or an error comes out (src/alerts/SPEC.md § Sending by
// e-mail › Secrecy; acceptance criterion EM12). Every value that must not come out holds a marker. Synthetic values.
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  b64,
  C1_ANSWERS,
  C2_ANSWERS,
  CRLF,
  Exchange,
  failedWith,
  idle,
  mailOf,
  SENT,
  useMailTimers,
  WAYS,
} from "../../tests/helpers/mail.js";
import type { MailFailure } from "./index.js";

useMailTimers();

const MARKED = {
  host: "marker-host.example.com",
  user: "marker-user",
  password: "marker-password",
  from: "marker-from@marker-a.example.com",
  to: "marker-to@marker-b.example.com",
} as const;
const mail = mailOf(MARKED);

/** An error with markers; `reads` counts how often someone looked at it. */
function markedError(): { readonly error: Error; readonly reads: () => number } {
  let reads = 0;
  const error = new Proxy(new Error("marker-error"), {
    get: (target, key): unknown => {
      reads += 1;
      return key === "message" ? "marker-error" : Reflect.get(target, key);
    },
  });
  return { error, reads: () => reads };
}

describe("EM12 no result holds a marker, and nothing is printed", () => {
  let printing: MockInstance[] = [];
  beforeEach(() => {
    const methods = ["debug", "dir", "error", "info", "log", "table", "trace", "warn"] as const;
    printing = [
      ...methods.map((name) => vi.spyOn(console, name).mockImplementation(() => undefined)),
      vi.spyOn(process.stdout, "write").mockReturnValue(true),
      vi.spyOn(process.stderr, "write").mockReturnValue(true),
    ];
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const reasons = Object.keys(WAYS) as (MailFailure | "sent")[];
  it.each(reasons)("%s", async (reason) => {
    for (const way of WAYS[reason]) {
      const { error, reads } = markedError();
      const { result } = await way(mail, { text: "marker-server", error });
      const calls = printing.flatMap((spy) => spy.mock.calls);
      // Strictly equal: no other field, whose value could hold something.
      expect(result).toStrictEqual(reason === "sent" ? SENT : failedWith(reason));
      expect(JSON.stringify(result)).not.toContain("marker");
      expect(calls).toEqual([]);
      expect(reads(), "an error is never read").toBe(0);
    }
  });

  it("connect throws an error with a marker: network", async () => {
    const { error, reads } = markedError();
    const exchange = new Exchange(mail, {
      connect: () => {
        throw error;
      },
    });
    await idle();
    const calls = printing.flatMap((spy) => spy.mock.calls);
    expect(exchange.outcome).toStrictEqual({ result: failedWith("network") });
    expect(calls).toEqual([]);
    expect(reads(), "an error is never read").toBe(0);
  });
});

describe("EM12 the password goes only into the login", () => {
  const { user, password } = MARKED;
  const SECRETS = [password, b64(password), b64(`\0${user}\0${password}`)];

  it.each([
    { name: "PLAIN", answers: C1_ANSWERS, login: `AUTH PLAIN ${b64(`\0${user}\0${password}`)}` },
    { name: "LOGIN", answers: C2_ANSWERS, login: b64(password) },
  ])("$name: no other command holds it or its base64", async ({ answers, login }) => {
    const exchange = new Exchange(mail);
    const commands = await exchange.play(answers);
    expect(commands.at(-1)).toBe(`QUIT${CRLF}`);
    expect(commands.filter((command) => command === login + CRLF)).toHaveLength(1);
    const others = commands.filter((command) => command !== login + CRLF).join("");
    for (const secret of SECRETS) expect(others).not.toContain(secret);
  });
});
