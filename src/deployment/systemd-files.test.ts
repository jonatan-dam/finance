// T125, T198 deployment: the systemd files (src/deployment/SPEC.md § Services and timers, § Acceptance criteria, DP1 to DP12).
// The files are read as text; no systemd is needed and nothing is started. The expected directives are written here,
// copied from § Synthetic examples, and are not read from the SPEC.
import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALERT,
  BACKUP,
  BACKUP_TIMER,
  CHECK,
  directivesWhere,
  type FileName,
  FILES,
  fillIn,
  formProblems,
  IMPORT,
  isFinanceUnit,
  namesInDirectory,
  PLACEHOLDERS,
  placeholdersIn,
  PUSH,
  SERVICES,
  TARGET,
  textOf,
  TIMER,
  TIMERS,
  unitOf,
  valuesOf,
  wordsOf,
} from "../../tests/helpers/deployment.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, readJson, repoPath } from "../../tests/helpers/json.js";

const NETWORK = "network-online.target";
const MIN_MS = 60_000;

// ---- DP1: the directives of § Synthetic examples, without Description= ----

/** "Common lines": in [Service] of every service. */
const COMMON = [
  "Type=oneshot",
  "Restart=no",
  "TimeoutStartSec=infinity",
  "User=finance",
  "Group=finance",
  "Environment=FINANCE_CONFIG=__CONFIG_FILE__",
  "Environment=FINANCE_SECRETS_DIR=__SECRETS_DIR__",
  "UnsetEnvironment=NODE_OPTIONS NODE_DEBUG NODE_DEBUG_NATIVE NODE_TLS_REJECT_UNAUTHORIZED NODE_EXTRA_CA_CERTS",
  "StandardInput=null",
  "StandardOutput=journal",
  "StandardError=journal",
  "UMask=0077",
  "LimitCORE=0",
  "NoNewPrivileges=yes",
  "CapabilityBoundingSet=",
  "ProtectSystem=strict",
  "ProtectHome=yes",
  "PrivateTmp=yes",
  "PrivateDevices=yes",
  "ProtectProc=invisible",
  "ProtectKernelTunables=yes",
  "ProtectKernelModules=yes",
  "ProtectKernelLogs=yes",
  "ProtectControlGroups=yes",
  "ProtectClock=yes",
  "ProtectHostname=yes",
  "RestrictNamespaces=yes",
  "RestrictRealtime=yes",
  "RestrictSUIDSGID=yes",
  "LockPersonality=yes",
  "SystemCallArchitectures=native",
];

/** E1 to E8: the directives of each section. */
const EXPECTED: Readonly<Record<FileName, Readonly<Record<string, readonly string[]>>>> = {
  [TIMER]: {
    Unit: [],
    Timer: ["OnCalendar=*-*-* *:05:00", "Persistent=true", "Unit=finance.target"],
    Install: ["WantedBy=timers.target"],
  },
  [TARGET]: {
    Unit: [
      "Wants=finance-import.service finance-push.service finance-check.service finance-alert.service",
      "StopWhenUnneeded=yes",
    ],
  },
  [IMPORT]: {
    Unit: [
      "Wants=network-online.target",
      "After=network-online.target",
      "RequiresMountsFor=__STORE_DIR__",
    ],
    Service: [
      ...COMMON,
      "ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/import-command/main.ts",
      "TimeoutStopSec=30min",
      "ReadWritePaths=-__STORE_DIR__",
      "RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK",
    ],
  },
  [PUSH]: {
    Unit: [
      "Wants=network-online.target",
      "After=network-online.target finance-import.service",
      "RequiresMountsFor=__STORE_DIR__",
    ],
    Service: [
      ...COMMON,
      "ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/push-command/main.ts",
      "TimeoutStopSec=5min",
      "KillMode=mixed",
      "RuntimeDirectory=finance-push",
      "RuntimeDirectoryMode=0700",
      "RuntimeDirectoryPreserve=yes",
      "ReadWritePaths=-__STORE_DIR__",
      "RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK",
    ],
  },
  [CHECK]: {
    Unit: ["After=finance-import.service finance-push.service", "RequiresMountsFor=__STORE_DIR__"],
    Service: [
      ...COMMON,
      "ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/check-command/main.ts",
      "ReadWritePaths=-__STORE_DIR__",
      "PrivateNetwork=yes",
      "RestrictAddressFamilies=AF_UNIX",
    ],
  },
  [ALERT]: {
    Unit: [
      "Wants=network-online.target",
      "After=network-online.target finance-import.service finance-push.service finance-check.service",
      "RequiresMountsFor=__STORE_DIR__",
    ],
    Service: [
      ...COMMON,
      "ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/alert-command/main.ts",
      "ReadWritePaths=-__STORE_DIR__",
      "RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK",
    ],
  },
  [BACKUP_TIMER]: {
    Unit: [],
    Timer: ["OnCalendar=*-*-* 03:35:00", "Persistent=true", "Unit=finance-backup.service"],
    Install: ["WantedBy=timers.target"],
  },
  [BACKUP]: {
    Unit: [
      "After=finance-import.service finance-push.service finance-check.service finance-alert.service",
      "RequiresMountsFor=__STORE_DIR__ __BACKUP_DIR__",
    ],
    Service: [
      ...COMMON,
      "ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/backup-command/main.ts",
      "ReadWritePaths=-__BACKUP_DIR__",
      "PrivateNetwork=yes",
      "RestrictAddressFamilies=AF_UNIX",
    ],
  },
};

/** The directives of each section but Description=, sorted, because their order is free. */
function sectionsOf(file: FileName): Record<string, string[]> {
  const { sections, directives } = unitOf(file);
  return Object.fromEntries(
    sections.map((name) => [
      name,
      directives
        .filter((d) => d.section === name && d.key !== "Description")
        .map((d) => `${d.key}=${d.value}`)
        .sort(),
    ]),
  );
}

describe("DP1 files and form", () => {
  it("the directory holds exactly the eight files", () => {
    expect(namesInDirectory()).toEqual([...FILES].sort());
  });

  it.each(FILES)("%s: every line has one of the forms, and none goes on on the next", (file) => {
    expect(formProblems(textOf(file))).toEqual([]);
  });

  it.each(FILES)("%s: the directives of each section are exactly those of the example", (file) => {
    const expected = Object.entries(EXPECTED[file]).map(([name, lines]) => [
      name,
      [...lines].sort(),
    ]);
    expect(sectionsOf(file)).toEqual(Object.fromEntries(expected));
  });

  it.each(FILES)("%s: has one Description=, in [Unit] and not empty", (file) => {
    const found = unitOf(file).directives.filter((d) => d.key === "Description");
    expect(found.map((d) => d.section)).toEqual(["Unit"]);
    expect(found[0]?.value).not.toBe("");
  });
});

// ---- DP2 ----

const PROGRAMS = [
  { file: IMPORT, entry: "src/import-command/main.ts", script: "finance:import" },
  { file: PUSH, entry: "src/push-command/main.ts", script: "finance:push" },
  { file: CHECK, entry: "src/check-command/main.ts", script: "finance:check" },
  { file: ALERT, entry: "src/alert-command/main.ts", script: "finance:alert" },
  { file: BACKUP, entry: "src/backup-command/main.ts", script: "finance:backup" },
] as const;

describe("DP2 program", () => {
  it.each(PROGRAMS)("$file: starts node itself with $entry, which exists", ({ file, entry }) => {
    expect(valuesOf(file, "ExecStart")).toEqual([
      `__NODE__ --disable-sigusr1 __REPOSITORY__/${entry}`,
    ]);
    expect(statSync(repoPath(entry)).isFile()).toBe(true);
  });

  it.each(PROGRAMS)("$file: starts the same as the script $script", ({ file, script }) => {
    const started = valuesOf(file, "ExecStart").map((value) =>
      value.replace("__NODE__ ", "node ").replace("__REPOSITORY__/", ""),
    );
    expect(started).toEqual([getAt(readJson("package.json"), `scripts.${script}`)]);
  });

  it("no directive of any file holds restore or pnpm", () => {
    expect(directivesWhere((d) => /restore|pnpm/.test(`${d.key}=${d.value}`))).toEqual([]);
  });
});

// ---- DP3 ----

type Pair = readonly [earlier: string, later: string];

/** The order between the finance units, as § Acceptance criteria defines it. */
function orderPairs(): Pair[] {
  const pairs = FILES.flatMap((file): Pair[] => {
    const startsAfter = [
      ...wordsOf(file, "After"),
      ...(file === TARGET ? wordsOf(file, "Wants") : []),
    ];
    const startsBefore = [
      ...wordsOf(file, "Before"),
      ...(file === TIMER || file === BACKUP_TIMER ? wordsOf(file, "Unit") : []),
    ];
    return [
      ...startsAfter.map((other): Pair => [other, file]),
      ...startsBefore.map((other): Pair => [file, other]),
    ];
  });
  return pairs.filter((pair) => pair.every(isFinanceUnit));
}

/** Takes away each unit with nothing before it, again and again. What is left is in or after a circle. */
function unitsInCircle(pairs: readonly Pair[]): string[] {
  let left: string[] = [...FILES];
  for (;;) {
    const next = left.filter((unit) =>
      pairs.some(([earlier, later]) => later === unit && left.includes(earlier)),
    );
    if (next.length === left.length) return left;
    left = next;
  }
}

describe("DP3 order", () => {
  it("finance.target asks for exactly the import, the push, the check and the alert command", () => {
    expect(wordsOf(TARGET, "Wants").sort()).toEqual([ALERT, CHECK, IMPORT, PUSH]);
  });

  it.each([
    { file: IMPORT, after: [] },
    { file: PUSH, after: [IMPORT] },
    { file: CHECK, after: [IMPORT, PUSH] },
    { file: ALERT, after: [CHECK, IMPORT, PUSH] },
    { file: BACKUP, after: [ALERT, CHECK, IMPORT, PUSH] },
  ] as const)("$file: is After= the finance units $after and no other", ({ file, after }) => {
    expect(wordsOf(file, "After").filter(isFinanceUnit).sort()).toEqual(after);
  });

  it("the order between the finance units has no circle", () => {
    const pairs = orderPairs();
    expect(pairs).toContainEqual([IMPORT, TARGET]);
    expect(pairs).toContainEqual([TIMER, TARGET]);
    expect(unitsInCircle(pairs)).toEqual([]);
  });
});

// ---- DP4 ----

const FORBIDDEN_FOR_FAILURES = [
  "Requires",
  "Requisite",
  "BindsTo",
  "PartOf",
  "Upholds",
  "Conflicts",
  "OnFailure",
  "OnSuccess",
  "RemainAfterExit",
  "SuccessExitStatus",
  "RestartForceExitStatus",
];

describe("DP4 failures", () => {
  it.each(SERVICES)("%s: is Type=oneshot with Restart=no", (file) => {
    expect(valuesOf(file, "Type")).toEqual(["oneshot"]);
    expect(valuesOf(file, "Restart")).toEqual(["no"]);
  });

  it("no file has a directive that ties a unit to the failure of another or hides an exit code", () => {
    expect(directivesWhere((d) => FORBIDDEN_FOR_FAILURES.includes(d.key))).toEqual([]);
  });

  it("no file has a Condition…= or an Assert…=", () => {
    expect(directivesWhere((d) => /^(?:Condition|Assert)/.test(d.key))).toEqual([]);
  });

  it("the only Exec…= is one ExecStart= in each service", () => {
    const exec = FILES.flatMap((file) =>
      unitOf(file)
        .directives.filter((d) => d.key.startsWith("Exec"))
        .map((d) => `${file} [${d.section}] ${d.key}`),
    );
    expect(exec).toEqual(SERVICES.map((file) => `${file} [Service] ExecStart`));
  });
});

// ---- DP5 ----

describe("DP5 times", () => {
  it.each([
    { file: TIMER, time: "*-*-* *:05:00", unit: TARGET },
    { file: BACKUP_TIMER, time: "*-*-* 03:35:00", unit: BACKUP },
  ] as const)("$file: starts $unit at $time, with Persistent=true and nothing else", (example) => {
    const timer = unitOf(example.file).directives.filter((d) => d.section === "Timer");
    expect(timer.map((d) => `${d.key}=${d.value}`).sort()).toEqual([
      `OnCalendar=${example.time}`,
      "Persistent=true",
      `Unit=${example.unit}`,
    ]);
  });

  it("finance.target has StopWhenUnneeded=yes", () => {
    expect(valuesOf(TARGET, "StopWhenUnneeded")).toEqual(["yes"]);
  });
});

// ---- DP6 ----

describe("DP6 turning on", () => {
  it("exactly the two timers have a section [Install]", () => {
    const withInstall = FILES.filter((file) => unitOf(file).sections.includes("Install"));
    expect(withInstall).toEqual([...TIMERS]);
  });

  it.each(TIMERS)("%s: [Install] has only WantedBy=timers.target", (file) => {
    const install = unitOf(file).directives.filter((d) => d.section === "Install");
    expect(install.map((d) => `${d.key}=${d.value}`)).toEqual(["WantedBy=timers.target"]);
  });

  it("only finance-backup.timer names finance-backup.service in a directive", () => {
    const naming = FILES.filter((file) =>
      unitOf(file).directives.some((d) => d.value.includes(BACKUP)),
    );
    expect(naming).toEqual([BACKUP_TIMER]);
  });
});

// ---- DP7 ----

describe("DP7 user and environment", () => {
  it.each(SERVICES)("%s: runs as the user and the group finance", (file) => {
    expect(valuesOf(file, "User")).toEqual(["finance"]);
    expect(valuesOf(file, "Group")).toEqual(["finance"]);
  });

  it.each(SERVICES)("%s: gets exactly the two variables", (file) => {
    expect(valuesOf(file, "Environment").sort()).toEqual([
      "FINANCE_CONFIG=__CONFIG_FILE__",
      "FINANCE_SECRETS_DIR=__SECRETS_DIR__",
    ]);
  });

  it.each(SERVICES)("%s: removes exactly the five variables that no command may get", (file) => {
    expect(valuesOf(file, "UnsetEnvironment")).toHaveLength(1);
    expect(wordsOf(file, "UnsetEnvironment").sort()).toEqual([
      "NODE_DEBUG",
      "NODE_DEBUG_NATIVE",
      "NODE_EXTRA_CA_CERTS",
      "NODE_OPTIONS",
      "NODE_TLS_REJECT_UNAUTHORIZED",
    ]);
  });

  it("no file has another source of variables or uses the credentials of systemd", () => {
    const forbidden =
      /^(?:EnvironmentFile$|PassEnvironment$|LoadCredential|SetCredential|ImportCredential)/;
    expect(directivesWhere((d) => forbidden.test(d.key))).toEqual([]);
  });
});

// ---- DP8 ----

describe("DP8 open files", () => {
  it.each(SERVICES)("%s: reads nothing and writes to the journal", (file) => {
    expect(valuesOf(file, "StandardInput")).toEqual(["null"]);
    expect(valuesOf(file, "StandardOutput")).toEqual(["journal"]);
    expect(valuesOf(file, "StandardError")).toEqual(["journal"]);
  });

  it("no file hands over a socket, a file or a terminal, and there is no .socket file", () => {
    const forbidden = ["Sockets", "OpenFile", "FileDescriptorStoreMax", "TTYPath"];
    expect(directivesWhere((d) => forbidden.includes(d.key))).toEqual([]);
    const all = readdirSync(repoPath("src/deployment"), { encoding: "utf8", recursive: true });
    expect(all.filter((name) => name.endsWith(".socket"))).toEqual([]);
  });
});

// ---- DP9 ----

/** The one TimeoutStopSec= of a service in ms; it is written as a whole number and `min`. */
function stopMs(file: FileName): number {
  const values = valuesOf(file, "TimeoutStopSec");
  const minutes = /^(\d+)min$/.exec(values[0] ?? "")?.[1];
  if (values.length !== 1 || minutes === undefined)
    throw new Error(`${file}: TimeoutStopSec= is not one whole number of minutes`);
  return Number(minutes) * MIN_MS;
}

/** A whole number of config/example.json. */
function configNumber(path: string): number {
  const value = getAt(readJson("config/example.json"), path);
  if (typeof value !== "number" || !Number.isSafeInteger(value))
    throw new Error(`config/example.json: ${path} is not a whole number`);
  return value;
}

/** The waits between the tries to save a new token (src/import-command/SPEC.md § Stop signal on the SB1 route). */
const TOKEN_SAVE_WAITS_MS = 4000;

/** The longest time of one request: every try ends at its time limit, with a wait between two tries. */
function longestRequestMs(adapter: "enable_banking" | "sb1"): number {
  const retries = configNumber(`adapters.${adapter}.max_retries`);
  const timeout = configNumber(`adapters.${adapter}.request_timeout_ms`);
  const backoff = configNumber(`adapters.${adapter}.retry_backoff_ms`);
  return (retries + 1) * timeout + retries * backoff;
}

describe("DP9 time to stop", () => {
  it.each(SERVICES)("%s: has no time limit for a run", (file) => {
    expect(valuesOf(file, "TimeoutStartSec")).toEqual(["infinity"]);
  });

  it("the import gets more time to stop than its longest fetch at an aggregator bank with the example config", () => {
    const pages = configNumber("adapters.enable_banking.max_pages");
    expect(stopMs(IMPORT)).toBeGreaterThan((pages + 1) * longestRequestMs("enable_banking"));
  });

  it("the import gets more time to stop than its longest time on the SB1 route with the example config", () => {
    const save = configNumber("adapters.sb1.request_timeout_ms") + TOKEN_SAVE_WAITS_MS;
    expect(stopMs(IMPORT)).toBeGreaterThan(2 * save + 3 * longestRequestMs("sb1"));
  });

  it("the push gets more time to stop than one step with the example config", () => {
    expect(stopMs(PUSH)).toBeGreaterThan(configNumber("actual.step_timeout_ms"));
  });

  it("only the import and the push have a TimeoutStopSec=", () => {
    const withTime = FILES.filter((file) => valuesOf(file, "TimeoutStopSec").length > 0);
    expect(withTime).toEqual([IMPORT, PUSH]);
  });

  it("only the push has a KillMode=, which is mixed, and no service changes the signals", () => {
    expect(directivesWhere((d) => d.key === "KillMode")).toEqual([`${PUSH}: KillMode=mixed`]);
    expect(directivesWhere((d) => ["SendSIGKILL", "KillSignal"].includes(d.key))).toEqual([]);
  });
});

// ---- DP10 ----

describe("DP10 files that a command may write", () => {
  it.each(SERVICES)("%s: has the basic limits", (file) => {
    expect(valuesOf(file, "ProtectSystem")).toEqual(["strict"]);
    expect(valuesOf(file, "ProtectHome")).toEqual(["yes"]);
    expect(valuesOf(file, "NoNewPrivileges")).toEqual(["yes"]);
    expect(valuesOf(file, "CapabilityBoundingSet")).toEqual([""]);
    expect(valuesOf(file, "UMask")).toEqual(["0077"]);
    expect(valuesOf(file, "LimitCORE")).toEqual(["0"]);
  });

  it.each([
    { file: IMPORT, path: "-__STORE_DIR__" },
    { file: PUSH, path: "-__STORE_DIR__" },
    { file: CHECK, path: "-__STORE_DIR__" },
    { file: ALERT, path: "-__STORE_DIR__" },
    { file: BACKUP, path: "-__BACKUP_DIR__" },
  ] as const)("$file: may write exactly $path", ({ file, path }) => {
    expect(valuesOf(file, "ReadWritePaths")).toEqual([path]);
  });

  it("only the push has a runtime directory, with mode 0700 and kept after the run", () => {
    expect(directivesWhere((d) => d.key.startsWith("RuntimeDirectory")).sort()).toEqual([
      `${PUSH}: RuntimeDirectory=finance-push`,
      `${PUSH}: RuntimeDirectoryMode=0700`,
      `${PUSH}: RuntimeDirectoryPreserve=yes`,
    ]);
  });

  it("no service makes or opens another directory", () => {
    const forbidden = [
      "StateDirectory",
      "CacheDirectory",
      "LogsDirectory",
      "ConfigurationDirectory",
      "BindPaths",
    ];
    expect(directivesWhere((d) => forbidden.includes(d.key))).toEqual([]);
  });

  it("no service has MemoryDenyWriteExecute=, with which Node.js does not work", () => {
    expect(directivesWhere((d) => d.key === "MemoryDenyWriteExecute")).toEqual([]);
  });
});

// ---- DP11 ----

describe("DP11 network", () => {
  it.each([CHECK, BACKUP] as const)("%s: has no network and does not wait for one", (file) => {
    expect(valuesOf(file, "PrivateNetwork")).toEqual(["yes"]);
    expect(valuesOf(file, "RestrictAddressFamilies")).toEqual(["AF_UNIX"]);
    expect(unitOf(file).directives.filter((d) => d.value.includes(NETWORK))).toEqual([]);
  });

  it.each([IMPORT, PUSH, ALERT] as const)("%s: has the network and waits for it", (file) => {
    expect(valuesOf(file, "PrivateNetwork")).toEqual([]);
    expect(valuesOf(file, "RestrictAddressFamilies")).toEqual([
      "AF_UNIX AF_INET AF_INET6 AF_NETLINK",
    ]);
    expect(wordsOf(file, "Wants")).toContain(NETWORK);
    expect(wordsOf(file, "After")).toContain(NETWORK);
  });

  it("no file has a directive that listens", () => {
    expect(directivesWhere((d) => d.key.startsWith("Listen"))).toEqual([]);
  });
});

// ---- DP12 ----

describe("DP12 placeholders", () => {
  const six = Object.keys(PLACEHOLDERS);

  it.each(FILES)("%s: holds no placeholder but the six, also in comments", (file) => {
    expect(placeholdersIn(textOf(file)).filter((name) => !six.includes(name))).toEqual([]);
  });

  it.each(FILES)(
    "%s: a slash in a directive is in a path that starts with a placeholder",
    (file) => {
      const paths = unitOf(file)
        .directives.flatMap((d) => d.value.match(/[A-Za-z0-9/._-]+/g) ?? [])
        .filter((run) => run.includes("/"))
        .map((run) => run.replace(/^-/, "")); // the `-` before a path that may be missing
      expect(paths.filter((path) => !six.some((name) => path.startsWith(name)))).toEqual([]);
    },
  );

  it.each(FILES)("%s: holds none of the forbidden signs and no IPv4 address", (file) => {
    expect(textOf(file).match(/[@%$]|:\/\/|\d{1,3}(?:\.\d{1,3}){3}/g)).toBeNull();
  });

  it.each(FILES)("%s: has no __ left with the synthetic values filled in", (file) => {
    expect(fillIn(textOf(file), PLACEHOLDERS)).not.toContain("__");
  });

  it.each(SERVICES)("%s: filled in, ExecStart= is three words, two of them paths", (file) => {
    const started = valuesOf(file, "ExecStart").map((v) => fillIn(v, PLACEHOLDERS).split(" "));
    const path: unknown = expect.stringMatching(/^\//);
    expect(started).toEqual([[path, expect.any(String), path]]);
  });
});
