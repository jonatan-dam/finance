// Helpers for the planner-web Startup tests (src/planner-web/SPEC.md § Startup, T032). Test code only.
// They build the SPEC's "valid setup" in new temporary directories, call `runPlannerWeb` and `runDemo`
// with captured output, and visit the page over a real loopback socket. Every value is invented.
//
// `run.ts` and `demo.ts` are not part of the module's public API, and they do not exist before the
// implementation. Their types are therefore written out here from the SPEC, and the files are loaded by
// path when a test calls them.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, expect, type MockInstance, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { allFacts } from "../../src/facts/index.js";
import { validConfig } from "./config.js";
import { docOf, fact, unknownFact } from "./facts.js";
import { removeTempDirs, tempDir, writeWithMode } from "./files.js";
import { control, formTo, type HtmlElement, parsePage } from "./html.js";
import { type Json, type JsonObject, readJson, repoPath } from "./json.js";
import { type DataEdits, plannerData, YEAR } from "./planner.js";
import { encodeFields, type Fields, FORM_TYPE } from "./planner-web.js";
import { exchange, head, parseResponse, type RawResponse } from "./raw-http.js";
import { sourceFor, zipOf } from "./tables.js";

// ---- Types of § Startup ----

export type RunIo = {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly dataDir: string;
  readonly repoDir: string;
  readonly stdoutIsTerminal: boolean;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly stopped: Promise<void>;
  readonly now: () => number;
  readonly randomBytes: (n: number) => Uint8Array;
};
export type DemoIo = Omit<RunIo, "env" | "stdoutIsTerminal"> & { readonly tempRoot: string };
type ExitCode = 0 | 1;
type Run<Io> = (io: Io) => Promise<ExitCode>;

/** A function of a file that the implementation adds; "not implemented" while there is no such file. */
export async function load(file: string, name: string): Promise<unknown> {
  const path = requireFile(file);
  const module = (await import(/* @vite-ignore */ pathToFileURL(path).href)) as Record<
    string,
    unknown
  >;
  const found = module[name];
  if (typeof found !== "function") throw new Error(`not implemented: ${file} exports no ${name}`);
  return found;
}

/** Absolute path of a repository file; "not implemented" while there is no such file. */
export function requireFile(file: string): string {
  const path = repoPath(file);
  if (!existsSync(path)) throw new Error(`not implemented: ${file} does not exist`);
  return path;
}

// ---- Texts of the SPEC ----

export const READY = "Planner page is ready";
export const DEMO = "Demo with synthetic data";
export const UNEXPECTED = "finance: unexpected error";

/**
 * Distinctive texts that `setUpStartup` puts into every place whose content may never reach stderr.
 * Lower case, so that they also fit in names and host names.
 */
export const MARKERS = {
  config: "configmarker-kd4",
  /** In the names of the directories for secrets, store, baseline, tables and link file. */
  path: "pathmarker-w7q",
  /** For secrets that tests paste in the wrong place. */
  secret: "secretmarker-zx8",
  baseline: "baselinemarker-rt2",
  scenario: "scenariomarker-vb6",
  /** In the messages of exceptions. */
  exception: "exceptionmarker-hn5",
} as const;

// ---- Ports ----

/**
 * The config wants a port in 1024–65535. These are below the range from which the system picks ports for
 * other tests, and each Vitest worker has its own hundred.
 */
let nextPort = 20_000 + (Number(process.env.VITEST_POOL_ID ?? "0") % 100) * 100;

/** Listens on 127.0.0.1; null when the port is in use. */
export function occupy(port: number): Promise<Server | null> {
  return new Promise((resolve) => {
    const server = createServer((socket) => socket.destroy());
    server.on("error", () => {
      resolve(null);
    });
    server.listen(port, "127.0.0.1", () => {
      resolve(server);
    });
  });
}

export const release = (server: Server): Promise<void> =>
  new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });

/** A port that nothing listens on now, and that no later call in this worker's file gives again. */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = nextPort;
    nextPort += 1;
    const server = await occupy(port);
    if (server === null) continue;
    await release(server);
    return port;
  }
}

/** Whether something listens on 127.0.0.1 at this port now. Synchronous, so a callback can ask. */
export function isListening(port: number): boolean {
  const local = `0100007F:${port.toString(16).toUpperCase().padStart(4, "0")}`;
  const LISTEN = "0A";
  return readFileSync("/proc/net/tcp", "utf8")
    .split("\n")
    .some((line) => {
      const [, address, , state] = line.trim().split(/\s+/);
      return address === local && state === LISTEN;
    });
}

// ---- The valid setup ----

export type SecretName = "store-path" | "store-key" | "planner-baseline-path";
export const SECRET_NAMES: readonly SecretName[] = [
  "store-path",
  "store-key",
  "planner-baseline-path",
];

export type Setup = {
  readonly port: number;
  /** The only path, with those below `dataDir`, that a message may show. */
  readonly configPath: string;
  readonly dataDir: string;
  /** Stands for the repository; the secrets directory is outside it. */
  readonly repoDir: string;
  readonly secretsDir: string;
  readonly storeDir: string;
  readonly storePath: string;
  readonly storeKey: Uint8Array;
  readonly baselinePath: string;
  /** An existing empty directory; the config has no `store.tables_dir` until `useTablesDir`. */
  readonly tablesDir: string;
  readonly linkDir: string;
  /** Not in the config until `useLinkFile`. */
  readonly linkPath: string;
  readonly env: { FINANCE_CONFIG?: string; FINANCE_SECRETS_DIR?: string };
};

const digest = (text: string): Buffer => createHash("sha256").update(text).digest();

/**
 * The SPEC's valid setup: a synthetic config (income year 2030) on a free port and without
 * `store.tables_dir`, a secrets directory with the three secrets, and the example baseline. The config,
 * the baseline and the private paths carry their markers.
 */
export async function setUpStartup(): Promise<Setup> {
  const shown = tempDir();
  const hidden = tempDir(`${MARKERS.path}-`);
  const directory = (parent: string, name: string): string => {
    const path = join(parent, name);
    mkdirSync(path, { mode: 0o700 });
    return path;
  };
  const storeDir = directory(hidden, "store");
  const linkDir = directory(hidden, "link");
  const setup: Setup = {
    port: await freePort(),
    configPath: join(shown, "config.json"),
    dataDir: directory(shown, "data"),
    repoDir: directory(shown, "repo"),
    secretsDir: directory(hidden, "credentials"),
    storeDir,
    storePath: join(storeDir, "app.db"),
    storeKey: Uint8Array.from(digest("synthetic store key")),
    baselinePath: join(directory(hidden, "baseline"), "baseline.json"),
    tablesDir: directory(hidden, "tables"),
    linkDir,
    linkPath: join(linkDir, "access-link"),
    env: {},
  };
  setup.env.FINANCE_CONFIG = setup.configPath;
  setup.env.FINANCE_SECRETS_DIR = setup.secretsDir;

  const config = validConfig() as JsonObject & {
    accounts: JsonObject[];
    alerts: JsonObject;
    actual: JsonObject;
    planner_web: JsonObject;
  };
  for (const account of config.accounts) account.nickname = MARKERS.config;
  config.alerts.to = `${MARKERS.config}@example.com`;
  config.actual.budget_ref = `secret:${MARKERS.config}`;
  config.planner_web.port = setup.port;
  config.planner_web.allowed_hosts = [`${MARKERS.config}.example`];
  writeJson(setup.configPath, config);

  const baseline = readJson("fixtures/planner-web/baseline-example.json") as JsonObject & {
    incomes: JsonObject[];
  };
  for (const income of baseline.incomes) income.label = MARKERS.baseline;
  writeJson(setup.baselinePath, baseline);

  putSecret(setup, "store-path", `${setup.storePath}\n`);
  putSecret(setup, "store-key", `${Buffer.from(setup.storeKey).toString("hex")}\n`);
  putSecret(setup, "planner-baseline-path", `${setup.baselinePath}\n`);

  mkdirSync(join(setup.dataDir, "tax"));
  writeFacts(setup);
  cpSync(
    repoPath(`fixtures/facts/data/tax/${String(YEAR)}.json`),
    join(setup.dataDir, "tax", `${String(YEAR)}.json`),
  );
  return setup;
}

const writeJson = (path: string, value: Json): string =>
  writeWithMode(path, `${JSON.stringify(value, null, 2)}\n`);

const editJson = (path: string, edit: (doc: JsonObject) => void): void => {
  const doc = JSON.parse(readFileSync(path, "utf8")) as JsonObject;
  edit(doc);
  writeJson(path, doc);
};

export const editConfig = (setup: Setup, edit: (doc: JsonObject) => void): void => {
  editJson(setup.configPath, edit);
};
export const editBaseline = (setup: Setup, edit: (doc: JsonObject) => void): void => {
  editJson(setup.baselinePath, edit);
};

export const putSecret = (setup: Setup, name: SecretName, content: string, mode = 0o600): string =>
  writeWithMode(join(setup.secretsDir, name), content, mode);

/** Sets one field of a section of the config. */
export const setConfig = (setup: Setup, section: string, key: string, value: Json): void => {
  editConfig(setup, (doc) => {
    (doc[section] as JsonObject)[key] = value;
  });
};

export const useLinkFile = (setup: Setup): void => {
  setConfig(setup, "planner_web", "access_link_file", setup.linkPath);
};
export const useTablesDir = (setup: Setup): void => {
  setConfig(setup, "store", "tables_dir", setup.tablesDir);
};

/** The text of the link file, as a link without its line break. */
export function linkInFile(setup: Setup): string {
  const content = readFileSync(setup.linkPath, "utf8");
  expect(content, "the link file ends with one line break").toMatch(/^[^\n]+\n$/);
  return content.slice(0, -1);
}

// ---- Facts and withholding tables ----

/** The download address in the synthetic facts; the fact's text goes on after it, as the real one does. */
export const TABLES_URL = "https://tables.example/2030/tables.zip";

/** The planner's synthetic table "9001": 50 000 a month → 13 000. */
export const tablesText = (): string => {
  const data = readJson("fixtures/planner/data.json") as { withholding_table_lines: string[] };
  return `${data.withholding_table_lines.join("\r\n")}\r\n`;
};

export const PIN_NAMES = [
  "url",
  "zip_sha256",
  "zip_bytes",
  "entry_name",
  "entry_sha256",
  "entry_bytes",
] as const;
export type PinName = (typeof PIN_NAMES)[number];
export type Pins = Readonly<Record<PinName, string>>;

/** The six values `tax.text_tables.<year>.*` for a zip of `text`. */
export function pinsFor(text = tablesText()): Pins {
  const source = sourceFor(zipOf(text), text);
  return {
    url: `${TABLES_URL} — one synthetic zip file`,
    zip_sha256: source.zipSha256,
    zip_bytes: String(source.zipBytes),
    entry_name: source.entryName,
    entry_sha256: source.entrySha256,
    entry_bytes: String(source.entryBytes),
  };
}

export const pinId = (name: PinName): string => `tax.text_tables.${String(YEAR)}.${name}`;

/** Facts to make unknown: pinned values by name, and others as in `plannerData`. */
export type FactEdits = {
  readonly unknown?: readonly PinName[];
  readonly plannerFacts?: DataEdits;
};

/** Writes `facts.json`: the planner's synthetic facts and the pinned values (if any), with edits. */
export function writeFacts(
  setup: Setup,
  pins: Partial<Pins> = {},
  { unknown = [], plannerFacts = {} }: FactEdits = {},
): void {
  const pinned = Object.entries(pins).map(([key, value]) => {
    const name = key as PinName;
    return unknown.includes(name)
      ? unknownFact(pinId(name))
      : fact(pinId(name), { unit: "text", value });
  });
  const planner = allFacts(plannerData(plannerFacts).facts) as unknown as JsonObject[];
  writeJson(join(setup.dataDir, "facts.json"), docOf([...planner, ...pinned]));
}

export const zipPath = (setup: Setup): string =>
  join(setup.tablesDir, `withholding-tables-${String(YEAR)}.zip`);

/** Puts the zip of `text` in the tables directory and its pinned values in the facts. */
export function installTables(setup: Setup, text = tablesText()): void {
  useTablesDir(setup);
  writeWithMode(zipPath(setup), zipOf(text));
  writeFacts(setup, pinsFor(text));
}

/** Adds an income of 50 000 a month with the synthetic table card "9001". */
export const addTableCardIncome = (setup: Setup): void => {
  editBaseline(setup, (doc) => {
    (doc.incomes as Json[]).push({
      id: "inc-003",
      label: MARKERS.baseline,
      gross_monthly_ore: 5_000_000,
      card: { method: "table", table_number: "9001" },
    });
  });
};

// ---- Random bytes ----

/** Every answer of `randomBytes` in this test: tokens, session ids, CSRF tokens, ids and demo keys. */
const draws: Buffer[] = [];
let drawn = 0;

/** Different bytes on every call, also between runs. */
export function randomBytes(n: number): Uint8Array {
  drawn += 1;
  const bytes = createHash("sha512")
    .update(`synthetic ${String(drawn)}`)
    .digest()
    .subarray(0, n);
  if (bytes.length !== n) throw new Error(`test setup: no ${String(n)} random bytes`);
  draws.push(bytes);
  return Uint8Array.from(bytes);
}

// ---- Runs ----

export type Running = {
  /** Lines of stdout and stderr so far. */
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly result: Promise<ExitCode>;
  /** Resolves when stderr has the ready line; rejects when the run ends without it. */
  readonly ready: Promise<void>;
  /** Gives the stop signal and waits for the result. */
  stop(): Promise<ExitCode>;
};

const runs: Running[] = [];

type Captured = Pick<RunIo, "out" | "err" | "stopped" | "now" | "randomBytes">;

function track(
  call: (io: Captured) => Promise<ExitCode>,
  over: Partial<Pick<Captured, "out" | "err">>,
): Running {
  const out: string[] = [];
  const err: string[] = [];
  const signal = Promise.withResolvers<undefined>();
  const ready = Promise.withResolvers<undefined>();
  const result = call({
    out: (line) => {
      out.push(line);
      over.out?.(line);
    },
    err: (line) => {
      err.push(line);
      over.err?.(line);
      if (line === READY) ready.resolve(undefined);
    },
    stopped: signal.promise,
    now: () => 1_900_000_000_000,
    randomBytes,
  });
  const ended = (): void => {
    ready.reject(new Error(`the run ended without "${READY}":\n${err.join("\n")}`));
  };
  result.then(ended, ended);
  // A test that expects an error does not wait for the ready line.
  ready.promise.catch(() => undefined);
  const running: Running = {
    out,
    err,
    result,
    ready: ready.promise,
    stop: () => {
      signal.resolve(undefined);
      return result;
    },
  };
  runs.push(running);
  return running;
}

/** Calls `runPlannerWeb`: on a terminal, unless `over` says otherwise. `out` and `err` are called after the capture. */
export async function start(setup: Setup, over: Partial<RunIo> = {}): Promise<Running> {
  const run = (await load("src/planner-web/run.ts", "runPlannerWeb")) as Run<RunIo>;
  const { env, dataDir, repoDir } = setup;
  return track(
    (captured) =>
      run({
        env: { ...env },
        dataDir,
        repoDir,
        stdoutIsTerminal: true,
        ...over,
        ...captured,
        stopped: over.stopped ?? captured.stopped,
        now: over.now ?? captured.now,
        randomBytes: over.randomBytes ?? captured.randomBytes,
      }),
    over,
  );
}

/** `start`, and waits until the page is ready. */
export async function startReady(setup: Setup, over: Partial<RunIo> = {}): Promise<Running> {
  const running = await start(setup, over);
  await running.ready;
  return running;
}

/** Calls `runDemo`. */
export async function startDemo(
  io: Pick<DemoIo, "dataDir" | "repoDir" | "tempRoot">,
): Promise<Running> {
  const run = (await load("src/planner-web/demo.ts", "runDemo")) as Run<DemoIo>;
  return track((captured) => run({ ...io, ...captured }), {});
}

/** The run ends by itself with the result 1, exactly these lines on stderr and nothing on stdout. */
export async function expectRefused(running: Running, lines: readonly string[]): Promise<void> {
  expect(await running.result).toBe(1);
  expect(running.err).toEqual(lines);
  expect(running.out).toEqual([]);
}

/** The newest access link on stdout. */
export function newestLink({ out }: Running): string {
  const link = out.at(-1);
  if (link === undefined) throw new Error("no access link on stdout");
  return link;
}

export const warnings = ({ err }: Running): string[] =>
  err.filter((line) => line.includes("warning"));

// ---- Checks after every test (W37, W39 and the invariant on stdout) ----

const LINK = /^http:\/\/127\.0\.0\.1:[0-9]{4,5}\/login\?token=[A-Za-z0-9_-]{43}$/;

function isLogLine(line: string): boolean {
  try {
    const entry = JSON.parse(line) as unknown;
    return typeof entry === "object" && entry !== null && "route" in entry;
  } catch {
    return false;
  }
}

/** What holds for the output of every run, whatever the test is about. */
function expectCleanOutput({ out, err }: Running): void {
  for (const line of out) expect(line, "stdout gets only access links").toMatch(LINK);
  for (const line of err)
    expect(
      !line.includes("\n") &&
        (line === READY || line === DEMO || line.startsWith("finance: ") || isLogLine(line)),
      `stderr line "${line}"`,
    ).toBe(true);
  const text = err.join("\n").toLowerCase();
  for (const marker of Object.values(MARKERS)) expect(text, "stderr").not.toContain(marker);
  // A very short byte string could be in any text by chance.
  const hidden = [digest("synthetic store key"), ...draws.filter(({ length }) => length >= 8)];
  for (const bytes of hidden)
    for (const form of ["hex", "base64url"] as const)
      expect(text, "a key, token or id on stderr").not.toContain(
        bytes.toString(form).toLowerCase(),
      );
}

/**
 * Registers hooks for the whole test file. After each test: every run is stopped, its output is checked,
 * and the temporary directories are removed. No test may use `console` or the global `fetch`.
 */
export function installStartupGuards(): void {
  let spies: MockInstance[] = [];
  beforeEach(() => {
    spies = [
      ...(["log", "info", "warn", "error", "debug"] as const).map((method) =>
        vi.spyOn(console, method).mockImplementation(() => undefined),
      ),
      vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(() => Promise.reject(new Error("the network must not be used"))),
    ];
  });
  afterEach(async () => {
    const ended = runs.splice(0);
    await Promise.allSettled(ended.map((running) => running.stop()));
    try {
      for (const running of ended) expectCleanOutput(running);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      draws.length = 0;
      vi.restoreAllMocks();
      removeTempDirs();
    }
  });
}

// ---- Visiting the page ----

/** A browser with a session. */
export type Visitor = { readonly port: number; readonly cookie: string; readonly csrf: string };

function send(
  port: number,
  method: string,
  target: string,
  cookie: string | null,
  body = "",
  moreHeaders: readonly string[] = [],
): Promise<RawResponse> {
  const lines = [
    `${method} ${target} HTTP/1.1`,
    `Host: 127.0.0.1:${String(port)}`,
    "Connection: close",
    ...moreHeaders,
    ...(cookie === null ? [] : [`Cookie: ${cookie}`]),
    ...(method === "POST"
      ? [`Content-Type: ${FORM_TYPE}`, `Content-Length: ${String(Buffer.byteLength(body))}`]
      : []),
  ];
  return exchange(port, head(...lines) + body).then(parseResponse);
}

/** A GET request without a session. */
export const getAnonymously = (port: number, target: string): Promise<RawResponse> =>
  send(port, "GET", target, null);

export const get = ({ port, cookie }: Visitor, target: string): Promise<RawResponse> =>
  send(port, "GET", target, cookie);

export const post = (
  { port, cookie, csrf }: Visitor,
  target: string,
  fields: Fields,
): Promise<RawResponse> => send(port, "POST", target, cookie, encodeFields({ csrf, ...fields }));

/** A POST to one of the JSON routes, which read the CSRF token from a header. */
export const postPreview = (
  { port, cookie, csrf }: Visitor,
  target: string,
  fields: Fields,
): Promise<RawResponse> =>
  send(port, "POST", target, cookie, encodeFields(fields), [`X-Csrf-Token: ${csrf}`]);

export const headerOf = (response: RawResponse, name: string): string | undefined =>
  response.headers.find(([key]) => key === name)?.[1];

/** Opens an access link, which must give 303 and a cookie, and reads the CSRF token off the list page. */
export async function logIn(link: string): Promise<Visitor> {
  const { port, pathname, search } = new URL(link);
  const response = await getAnonymously(Number(port), `${pathname}${search}`);
  expect(response.status, "opening the access link").toBe(303);
  const cookie = /^planner_session=[^;]+/.exec(headerOf(response, "set-cookie") ?? "")?.[0];
  if (cookie === undefined) throw new Error("the login sets no session cookie");
  const page = await getPage({ port: Number(port), cookie, csrf: "" }, "/");
  return { port: Number(port), cookie, csrf: control(formTo(page, "/logout"), "csrf").value };
}

/** The page of a 200 response. */
export async function getPage(visitor: Visitor, target: string): Promise<HtmlElement> {
  const response = await get(visitor, target);
  expect(response.status, `GET ${target}`).toBe(200);
  return parsePage(response.body);
}

/** Creates a scenario and gives the path of its page. */
export async function createScenario(visitor: Visitor, name: string): Promise<string> {
  const response = await post(visitor, "/scenarios", { name });
  expect(response.status, "creating a scenario").toBe(303);
  const path = headerOf(response, "location");
  if (path === undefined) throw new Error("no path to the new scenario");
  return path;
}
