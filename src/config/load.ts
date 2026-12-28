// Loading the instance config: path from the environment, read-only file access, validation and a
// deep freeze (SPEC.md § Instance config › Loading). Never writes; reads only the given path.

import { readFileSync } from "node:fs";
import { dedupeIssues, fixedMessage, fromZodIssues } from "./issues.js";
import { checkRules } from "./rules.js";
import { configSchema } from "./schema.js";
import type { ConfigIssue, ConfigLoadError, ConfigResult, InstanceConfig } from "./types.js";

/** Name of the environment variable that holds the instance-config path; read only by entry points. */
export const CONFIG_PATH_ENV = "FINANCE_CONFIG";

function fail<T>(issues: readonly ConfigIssue[]): ConfigResult<T> {
  return { ok: false, error: { issues } };
}

/** Path from the environment; unset or empty is a `not-configured` issue. No default path, no fallback. */
export function configPathFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): ConfigResult<string> {
  const path = env[CONFIG_PATH_ENV];
  if (path === undefined || path === "") {
    return fail([
      { kind: "not-configured", file: "", path: "", message: `${CONFIG_PATH_ENV} is not set` },
    ]);
  }
  return { ok: true, value: path };
}

function errorCode(e: unknown): string | undefined {
  if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string")
    return e.code;
  return undefined;
}

/** Read the file at `path` (read-only, UTF-8, plain JSON), validate it, and return a deeply frozen config. */
export function loadConfig(path: string): ConfigResult<InstanceConfig> {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if (errorCode(e) === "ENOENT") {
      return fail([{ kind: "not-found", file: path, path: "", message: "file not found" }]);
    }
    return fail([{ kind: "unreadable", file: path, path: "", message: "file cannot be read" }]);
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    // V8's message quotes input text, so it is never used.
    return fail([{ kind: "invalid-json", file: path, path: "", message: "not valid JSON" }]);
  }
  return parseConfig(input, path);
}

/** Validate an already-parsed JSON value (pure; `file` is used only in issues). */
export function parseConfig(input: unknown, file: string): ConfigResult<InstanceConfig> {
  const parsed = configSchema.safeParse(input, { error: fixedMessage });
  const schemaIssues = parsed.success ? [] : fromZodIssues(parsed.error.issues, file);
  const issues = dedupeIssues([...schemaIssues, ...checkRules(input, file)]);
  if (issues.length > 0 || !parsed.success) {
    // A failed parse always has at least one issue; the guard keeps "no partial config" explicit.
    return fail(
      issues.length > 0
        ? issues
        : [{ kind: "invalid-schema", file, path: "", message: "invalid config" }],
    );
  }
  // The _comment and _synthetic markers are dropped; the returned config holds only the schema fields.
  const d = parsed.data;
  const config: InstanceConfig = {
    version: d.version,
    banks: d.banks,
    profiles: d.profiles,
    accounts: d.accounts,
    loans: d.loans,
    tax: d.tax,
    ingest: d.ingest,
    // A fresh object per parse, so deepFreeze never freezes a shared default (plan step 3).
    adapters: d.adapters ?? {},
    sync: d.sync,
    hosting: d.hosting,
    alerts: d.alerts,
    actual: d.actual,
    store: d.store,
    // Keys only when present, so an absent section has no key (T014 PL2).
    ...(d.planner === undefined ? {} : { planner: d.planner }),
    ...(d.planner_web === undefined ? {} : { planner_web: d.planner_web }),
    ...(d.reconcile === undefined ? {} : { reconcile: d.reconcile }),
    ...(d.backup === undefined ? {} : { backup: d.backup }),
    ...(d.planner_baseline === undefined ? {} : { planner_baseline: d.planner_baseline }),
  };
  return { ok: true, value: deepFreeze(config) };
}

/**
 * One line per issue: `<file>: <path>: <message>`. The path is omitted when "", and so is the file
 * for `not-configured` (there is no file yet).
 */
export function formatConfigIssues(error: ConfigLoadError): string {
  return error.issues
    .map((i) => [i.file, i.path, i.message].filter((part) => part !== "").join(": "))
    .join("\n");
}

/** Freeze an object graph in place. Rates are frozen too; their parts never change. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
