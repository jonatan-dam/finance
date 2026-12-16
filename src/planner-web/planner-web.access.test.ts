// T031 planner-web: Host check, access token and sessions (src/planner-web/SPEC.md § Request pipeline,
// § Access token and sessions; criteria W3, W5, W6, W7 and W32).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  cookieOf,
  get,
  getRequest,
  header,
  HOST,
  IDLE_MS,
  pendingLogin,
  post,
  postRequest,
  postRoutes,
  SCN,
  seed,
  type Session,
  setUp,
  setUpUnstarted,
  signedIn,
  signIn,
  tour,
  TWO_COSTS,
} from "../../tests/helpers/planner-web.js";

const LINK = /^http:\/\/127\.0\.0\.1:8790\/login\?token=([A-Za-z0-9_-]{43})$/;
const COOKIE = /^planner_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/$/;
const base64url = (bytes: Uint8Array | undefined): string =>
  Buffer.from(bytes ?? []).toString("base64url");
const status = async (response: Promise<{ status: number }>): Promise<number> =>
  (await response).status;

/** Text that only planner data would put on a page. */
const PLANNER_DATA = /Toured|category cat-food|data-value|Baseline loaded/;

describe("W3 Host check", () => {
  it.each([
    ["no header", undefined],
    ["an empty header", ""],
    ["another host", "attacker.example"],
    ["another host with the right port", "attacker.example:8790"],
    ["a loopback host on the wrong port", "127.0.0.1:8791"],
    ["a loopback host without a port", "127.0.0.1"],
    ["localhost without a port", "localhost"],
    ["an allowed host on a port that is not listed", "planner.example:8790"],
    ["a loopback name that is not listed", "localtest.example:8790"],
    ["another loopback address", "127.0.0.2:8790"],
    ["the IPv6 loopback address", "[::1]:8790"],
    ["an allowed host as a prefix", "planner.example.attacker.example"],
    ["two hosts in one value", `${HOST}, attacker.example`],
  ])("%s gives 421, no cookie and no planner data", async (_name, host) => {
    const { h, s } = await signedIn();
    seed(h, { name: "Toured" });
    const login = pendingLogin(h);
    for (const target of ["/", at(SCN), "/style.css", "/nowhere", login]) {
      const response = await get(h, target, s, { host });
      expect(response.status, target).toBe(421);
      expect(header(response, "set-cookie"), target).toBeNull();
      expect(response.body, target).not.toMatch(PLANNER_DATA);
      expect(h.logs.at(-1), target).toEqual({
        method: "GET",
        route: "unmatched",
        status: 421,
        event: "host-refused",
      });
    }
    expect(h.announced, "the pending token is not used up").toHaveLength(2);
  });

  it.each([
    "127.0.0.1:8790",
    "localhost:8790",
    "LocalHost:8790",
    "planner.example",
    "PLANNER.EXAMPLE",
    "two.example:8443",
    "Two.Example:8443",
  ])("%s passes", async (host) => {
    const settings = { allowedHosts: ["planner.example", "two.example:8443"] };
    const { h, s } = await signedIn({ settings });
    expect(await status(get(h, "/", s, { host }))).toBe(200);
  });

  it("uses the port of the settings", async () => {
    const h = setUp({ settings: { port: 9000 } });
    expect(h.announced[0]).toMatch(/^http:\/\/127\.0\.0\.1:9000\/login\?token=/);
    const own = { host: "127.0.0.1:9000" };
    const s = { cookie: cookieOf(await get(h, pendingLogin(h), null, own)), csrf: "" };
    expect(await status(get(h, "/", s, own))).toBe(200);
    expect(await status(get(h, "/", s, { host: HOST }))).toBe(421);
  });
});

describe("W5 access link", () => {
  it("nothing is announced before start(); start() announces one link with 43 base64url characters", () => {
    const h = setUpUnstarted();
    expect(h.announced).toEqual([]);
    h.web.start();
    expect(h.announced).toHaveLength(1);
    expect(h.announced[0]).toMatch(LINK);
  });

  it("the token is base64url of 32 bytes from the injected randomBytes", () => {
    const h = setUp();
    const token = LINK.exec(h.announced[0] ?? "")?.[1];
    expect(h.draws.map((d) => d.length)).toContain(32);
    expect(h.draws.map(base64url)).toContain(token);
  });

  it("no token and no session id appears in a log entry or a page, over every route", async () => {
    const { steps, secrets } = await tour();
    expect(secrets.length).toBeGreaterThan(3);
    for (const { name, response, logged } of steps) {
      const headers = Object.entries(response.headers).filter(
        ([key]) => key.toLowerCase() !== "set-cookie",
      );
      const shown = JSON.stringify([response.body, headers, logged]);
      for (const secret of secrets) expect(shown.includes(secret), name).toBe(false);
    }
  });
});

describe("W6 login", () => {
  it("the pending token gives 303 to /, a session cookie and a new, different link", async () => {
    const h = setUp();
    const response = await get(h, pendingLogin(h));
    expect(response.status).toBe(303);
    expect(header(response, "location")).toBe("/");
    expect(response.body).toBe("");
    expect(header(response, "set-cookie")).toMatch(COOKIE);
    expect(h.announced).toHaveLength(2);
    expect(h.announced[1]).toMatch(LINK);
    expect(h.announced[1]).not.toBe(h.announced[0]);
  });

  it("the session id comes from 32 random bytes of its own, not from the token", async () => {
    const h = setUp();
    const id = cookieOf(await get(h, pendingLogin(h))).replace("planner_session=", "");
    expect(h.draws.filter((d) => d.length === 32).map(base64url)).toContain(id);
    for (const link of h.announced) expect(link).not.toContain(id);
  });

  it("the CSRF token is another 32 random bytes, different from the session id and the tokens", async () => {
    const { h, s } = await signedIn();
    expect(h.draws.filter((d) => d.length === 32).map(base64url)).toContain(s.csrf);
    expect(s.cookie).not.toContain(s.csrf);
    for (const link of h.announced) expect(link).not.toContain(s.csrf);
  });

  it("Secure is set exactly when cookieSecure is true", async () => {
    const h = setUp({ settings: { cookieSecure: true } });
    const cookie = header(await get(h, pendingLogin(h)), "set-cookie") ?? "";
    expect(cookie).toMatch(/; Secure$/);
    expect(cookie.replace(/; Secure$/, "")).toMatch(COOKIE);
  });

  it("the same token again, a wrong token and no token give 401, no cookie and no new link", async () => {
    const h = setUp();
    const used = pendingLogin(h);
    await get(h, used);
    const token = new URL(h.announced.at(-1) ?? "").searchParams.get("token") ?? "";
    const changed = `${token.startsWith("A") ? "B" : "A"}${token.slice(1)}`;
    for (const target of [
      used,
      "/login",
      "/login?token=",
      "/login?token=wrong",
      `/login?token=${changed}`,
      `/login?token=${token.slice(0, -1)}`,
      `/login?token=${token}x`,
      `/login?other=${token}`,
      `/login?token=wrong&token=${token}`,
    ]) {
      const response = await get(h, target);
      expect(response.status, target).toBe(401);
      expect(header(response, "set-cookie"), target).toBeNull();
      expect(h.logs.at(-1), target).toMatchObject({ route: "login", event: "login-refused" });
    }
    expect(h.announced).toHaveLength(2);
    expect(await status(get(h, pendingLogin(h))), "the pending token still works").toBe(303);
  });

  it("the first token of the query counts", async () => {
    const h = setUp();
    expect(await status(get(h, `${pendingLogin(h)}&token=wrong`))).toBe(303);
  });
});

describe("W7 sessions", () => {
  const unknown: Session = { cookie: `planner_session=${"A".repeat(43)}`, csrf: "A".repeat(43) };

  it.each([
    ["no cookie", null],
    ["an unknown session", unknown],
    ["an empty cookie", { cookie: "planner_session=", csrf: "" }],
    ["another cookie", { cookie: "other=1", csrf: "" }],
  ])(
    "every route but login and style gives 401 and no planner data: %s",
    async (_name, session) => {
      const h = setUp();
      seed(h, { name: "Toured", changes: TWO_COSTS });
      const before = h.repo.all();
      const requests = [
        ...["/", at(SCN), at(SCN, "/delete"), at(SCN, "/changes/new?kind=add-loan")].map((target) =>
          getRequest(target, session),
        ),
        ...postRoutes(SCN).map(([, target, fields]) => postRequest(target, fields, session)),
        postRequest("/logout", {}, session),
      ];
      for (const request of requests) {
        const response = await h.web.handle(request);
        const name = `${request.method} ${request.target}`;
        expect(response.status, name).toBe(401);
        expect(header(response, "set-cookie"), name).toBeNull();
        expect(response.body, name).not.toMatch(PLANNER_DATA);
        expect(h.logs.at(-1), name).toMatchObject({ status: 401, event: null });
      }
      expect(h.repo.writes).toEqual([]);
      expect(h.repo.all()).toEqual(before);
      expect(await status(get(h, "/style.css", session))).toBe(200);
    },
  );

  it("the 401 page says to open the access link printed on the server console", async () => {
    const { body } = await get(setUp(), "/");
    expect(body).toMatch(/access link/i);
    expect(body).toMatch(/console/i);
  });

  it("a session cookie among other cookies is found", async () => {
    const { h, s } = await signedIn();
    expect(await status(get(h, "/", { ...s, cookie: `a=1; ${s.cookie}; b=2` }))).toBe(200);
  });

  it("exactly the idle limit after the last request passes; 1 ms later gives 401 and the session is gone", async () => {
    const { h, s } = await signedIn();
    h.clock.now += IDLE_MS;
    expect(await status(get(h, "/", s))).toBe(200);
    h.clock.now += IDLE_MS;
    expect(await status(get(h, "/", s)), "the request before restarted the limit").toBe(200);
    h.clock.now += IDLE_MS + 1;
    expect(await status(get(h, "/", s))).toBe(401);
    expect(h.logs.at(-1)).toMatchObject({ route: "list", event: "session-expired" });
    expect(await status(get(h, "/", s))).toBe(401);
    expect(h.logs.at(-1)).toMatchObject({ event: null });
    h.clock.now -= IDLE_MS;
    expect(await status(get(h, "/", s)), "also when the clock goes back").toBe(401);
  });

  it("the limit follows sessionIdleMinutes", async () => {
    const { h, s } = await signedIn({ settings: { sessionIdleMinutes: 1 } });
    h.clock.now += 60_000;
    expect(await status(get(h, "/", s))).toBe(200);
    h.clock.now += 60_001;
    expect(await status(get(h, "/", s))).toBe(401);
  });

  it("a refused request after the session check also restarts the limit", async () => {
    const { h, s } = await signedIn();
    h.clock.now += IDLE_MS;
    expect(await status(post(h, "/scenarios", { csrf: "wrong" }, s))).toBe(403);
    h.clock.now += IDLE_MS;
    expect(await status(get(h, "/", s))).toBe(200);
  });

  it("POST /logout ends the session, clears the cookie and answers 303 to /", async () => {
    const { h, s } = await signedIn();
    const response = await post(h, "/logout", {}, s);
    expect(response.status).toBe(303);
    expect(header(response, "location")).toBe("/");
    expect(header(response, "set-cookie")).toBe(
      "planner_session=; Max-Age=0; HttpOnly; SameSite=Strict; Path=/",
    );
    expect(await status(get(h, "/", s))).toBe(401);
    expect(h.logs.at(-1)).toMatchObject({ event: null });
  });
});

describe("W32 several sessions", () => {
  it("login with a live session's cookie ends that session", async () => {
    const { h, s } = await signedIn();
    const next = await signIn(h, s);
    expect(next.cookie).not.toBe(s.cookie);
    expect(await status(get(h, "/", s))).toBe(401);
    expect(await status(get(h, "/", next))).toBe(200);
  });

  it("a refused login leaves the session of its cookie alone", async () => {
    const { h, s } = await signedIn();
    expect(await status(get(h, "/login?token=wrong", s))).toBe(401);
    expect(await status(get(h, "/", s))).toBe(200);
  });

  it("two logins without a cookie give two sessions; logging out of one leaves the other", async () => {
    const { h, s: first } = await signedIn();
    const second = await signIn(h);
    expect(second.cookie).not.toBe(first.cookie);
    expect(second.csrf).not.toBe(first.csrf);
    expect(await status(get(h, "/", first))).toBe(200);
    expect(await status(get(h, "/", second))).toBe(200);
    expect(await status(post(h, "/logout", {}, first))).toBe(303);
    expect(await status(get(h, "/", first))).toBe(401);
    expect(await status(get(h, "/", second))).toBe(200);
  });

  it("one session's CSRF token is refused in another session", async () => {
    const { h, s: first } = await signedIn();
    const second = await signIn(h);
    const response = await post(h, "/scenarios", { name: "x", csrf: first.csrf }, second);
    expect(response.status).toBe(403);
    expect(h.repo.writes).toEqual([]);
  });

  it("each session has its own idle limit", async () => {
    const { h, s: first } = await signedIn();
    const second = await signIn(h);
    h.clock.now += IDLE_MS;
    expect(await status(get(h, "/", second))).toBe(200);
    h.clock.now += 1;
    expect(await status(get(h, "/", first))).toBe(401);
    expect(await status(get(h, "/", second))).toBe(200);
  });
});
