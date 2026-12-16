// T032 planner-web Startup: a normal run on a terminal (src/planner-web/SPEC.md § Startup; criteria W33,
// W34, W35 and W44, examples Y1 and Y10). Each test runs `runPlannerWeb` on the SPEC's valid setup, built
// in temporary directories by tests/helpers/startup.ts, and visits the page over loopback.
import { rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { openFilesUnder } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readableText } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { closed, head, open } from "../../tests/helpers/raw-http.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  createScenario,
  get,
  getAnonymously,
  getPage,
  installStartupGuards,
  isListening,
  logIn,
  MARKERS,
  newestLink,
  READY,
  setUpStartup,
  start,
  startReady,
} from "../../tests/helpers/startup.js";
import { openStore } from "../store/index.js";

installStartupGuards();

describe("W33 a valid setup on a terminal", () => {
  it("Y1: one link on stdout, the ready line on stderr, and the result 0 after the stop", async () => {
    const setup = await setUpStartup();
    const run = await startReady(setup);
    expect(run.out).toHaveLength(1);
    expect(newestLink(run)).toMatch(
      new RegExp(`^http://127\\.0\\.0\\.1:${String(setup.port)}/login\\?token=[A-Za-z0-9_-]{43}$`),
    );
    expect(run.err).toEqual([READY]);
    expect(await run.stop()).toBe(0);
    expect(run.out).toHaveLength(1);
    expect(run.err).toEqual([READY]);
  });

  it("the link gives 303 and a cookie, the list page says that the baseline is loaded, and stdout has a second link", async () => {
    const run = await startReady(await setUpStartup());
    const first = newestLink(run);
    const visitor = await logIn(first); // checks the 303 and the cookie
    expect(readableText(await getPage(visitor, "/"))).toContain("Baseline loaded");
    expect(run.out).toHaveLength(2);
    expect(newestLink(run)).not.toBe(first);
    await logIn(newestLink(run));
    expect(run.out).toHaveLength(3);
  });

  it("the link is shown only once the server listens, and the ready line comes after it", async () => {
    const setup = await setUpStartup();
    const listening: boolean[] = [];
    const linksAtReady: number[] = [];
    let links = 0;
    await startReady(setup, {
      out: () => {
        listening.push(isListening(setup.port));
        links += 1;
      },
      err: (line) => {
        if (line === READY) linksAtReady.push(links);
      },
    });
    expect(listening).toEqual([true]);
    expect(linksAtReady).toEqual([1]);
  });

  it("reads no environment variable but FINANCE_CONFIG and FINANCE_SECRETS_DIR", async () => {
    const setup = await setUpStartup();
    const read = new Set<string | symbol>();
    const env = new Proxy(setup.env, {
      get: (target, name) => {
        read.add(name);
        return Reflect.get(target, name) as unknown;
      },
    });
    await startReady(setup, { env });
    expect([...read].sort()).toEqual(["FINANCE_CONFIG", "FINANCE_SECRETS_DIR"]);
  });

  it("Y10: without a baseline file the page starts, and the list says that the file is not found", async () => {
    const setup = await setUpStartup();
    rmSync(setup.baselinePath);
    const run = await startReady(setup);
    const visitor = await logIn(newestLink(run));
    expect(readableText(await getPage(visitor, "/"))).toContain("Baseline file not found");
    expect(await run.stop()).toBe(0);
  });
});

describe("W34 scenarios are kept between runs", () => {
  it("a scenario created in one run is listed in the next run with the same setup", async () => {
    const setup = await setUpStartup();
    const name = `Kept ${MARKERS.scenario}`;
    const first = await startReady(setup);
    const path = await createScenario(await logIn(newestLink(first)), name);
    expect(await first.stop()).toBe(0);

    const second = await startReady(setup);
    const visitor = await logIn(newestLink(second));
    expect(readableText(await getPage(visitor, "/"))).toContain(name);
    expect(readableText(await getPage(visitor, path))).toContain(name);
  });
});

describe("W35 the stop", () => {
  it("gives 0, refuses new connections, and the store can be opened again", async () => {
    const setup = await setUpStartup();
    const run = await startReady(setup);
    await createScenario(await logIn(newestLink(run)), MARKERS.scenario);
    expect(await run.stop()).toBe(0);
    await expect(open(setup.port)).rejects.toThrow(/ECONNREFUSED/);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
    const store = await openStore({
      path: setup.storePath,
      key: setup.storeKey,
      busyTimeoutMs: 0,
      maxScenarioBytes: 1_000_000,
    });
    if (!store.ok) throw new Error(`the store cannot be opened again: ${store.error.kind}`);
    const scenarios = await store.value.scenarios.list();
    store.value.close();
    expect(scenarios.ok && scenarios.value).toHaveLength(1);
  });

  it("closes connections that are still open", async () => {
    const setup = await setUpStartup();
    const run = await startReady(setup);
    const idle = await open(setup.port);
    const halfSent = await open(setup.port, "GET / HT");
    expect(await run.stop()).toBe(0);
    await Promise.all([closed(idle), closed(halfSent)]);
  });

  it("a stop signal before the start takes effect once the start is complete, with the result 0", async () => {
    const setup = await setUpStartup();
    const run = await start(setup, { stopped: Promise.resolve() });
    expect(await run.result).toBe(0);
    expect(run.out).toHaveLength(1);
    expect(run.err).toEqual([READY]);
    expect(isListening(setup.port)).toBe(false);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
  });
});

describe("W44 the request log", () => {
  it("each request gives one line of JSON on stderr with method, route, status and event, in that order", async () => {
    const setup = await setUpStartup();
    const run = await startReady(setup);
    const { port } = setup;
    const before = run.err.length;
    const visitor = await logIn(newestLink(run)); // the login and the list page
    const path = await createScenario(visitor, MARKERS.scenario);
    await get(visitor, path);
    await getAnonymously(port, "/");
    await getAnonymously(port, `/${MARKERS.scenario}?q=${MARKERS.scenario}`);
    await getAnonymously(port, `/login?token=${MARKERS.secret}`);
    const other = await open(
      port,
      head("DELETE / HTTP/1.1", `Host: 127.0.0.1:${String(port)}`, "Connection: close"),
    );
    await closed(other);

    const entry = (method: string, route: string, status: number, event: string | null = null) => ({
      method,
      route,
      status,
      event,
    });
    const expected = [
      entry("GET", "login", 303, "login"),
      entry("GET", "list", 200),
      entry("POST", "create", 303),
      entry("GET", "show", 200),
      entry("GET", "list", 401),
      entry("GET", "unmatched", 404),
      entry("GET", "login", 401, "login-refused"),
      entry("OTHER", "list", 405),
    ];
    const lines = run.err.slice(before);
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual(expected);
    for (const line of lines)
      expect(Object.keys(JSON.parse(line) as object)).toEqual([
        "method",
        "route",
        "status",
        "event",
      ]);
  });
});
