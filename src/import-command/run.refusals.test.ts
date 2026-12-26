// T080 import command: refusals and "nothing to import" (src/import-command/SPEC.md § Order of a command, § Messages;
// criteria IC2 and IC3). Every refusal is tried on a store that already holds imported data, at a time when both
// accounts are due, so a request or a changed row would show: `command` checks both for every exit code 1.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret, withoutRoute } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  command,
  configure,
  configureFacts,
  DAILY,
  done,
  type Edit,
  FACT_IDS,
  factOf,
  NO_ACCOUNT,
  type Over,
  PAUSE,
  type Ran,
  rows,
  skipped,
  syncOf,
  withBankA,
  type World,
  world,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
import { configPathFromEnv, formatConfigIssues, loadConfig } from "../config/index.js";
import { loadFacts } from "../facts/index.js";

afterEach(removeTempDirs);

/** What a cause of a refusal changes; two causes can change the same machine. */
type Machine = {
  readonly config: Edit[];
  readonly facts: ((facts: JsonObject[]) => JsonObject[])[];
  readonly secrets: ((w: World) => void)[];
  readonly env: Record<string, undefined>;
  over: Over;
};
type Cause = {
  readonly name: string;
  /** The causes with the same one exclude each other. */
  readonly group: string;
  readonly apply: (m: Machine) => void;
  /** The lines of the message; those about the config are worked out from the config itself. */
  readonly message: string | ((w: World) => readonly string[]);
};

const UNKNOWN = {
  value: "unknown",
  status: "unknown",
  label: "?",
  source: null,
  checked_on: null,
} as const;
const removeSecret =
  (name: string) =>
  ({ secrets }: Machine): void => {
    secrets.push(({ setup }) => {
      rmSync(join(setup.secretsDir, name));
    });
  };
const configIssues = ({ setup }: World): readonly string[] => {
  const loaded = loadConfig(setup.configPath);
  return loaded.ok ? [] : formatConfigIssues(loaded.error).split("\n");
};
const unknownFact = (id: string): Cause => ({
  name: `${id} unknown`,
  group: id,
  apply: (m) => m.facts.push(factOf(id, UNKNOWN)),
  message: `fact ${id}: unknown`,
});

/** Every cause in the order in which the command must find it (§ Order of a command). */
const CAUSES: readonly Cause[] = [
  {
    name: "an argument",
    group: "arguments",
    apply: (m) => (m.over = { ...m.over, args: ["argmark"] }),
    message: "the command takes no arguments",
  },
  {
    name: "FINANCE_CONFIG not set",
    group: "config",
    apply: (m) => (m.env.FINANCE_CONFIG = undefined),
    message: () => {
      const path = configPathFromEnv({});
      return path.ok ? [] : formatConfigIssues(path.error).split("\n");
    },
  },
  {
    name: "a config that is not valid",
    group: "config",
    apply: (m) => m.config.push(syncOf({ times: [], timezone: "Nowhere/Example" })),
    message: configIssues,
  },
  {
    name: "a config without ingest.fetch",
    group: "config",
    apply: (m) => m.config.push((doc) => delete (doc.ingest as JsonObject).fetch),
    message: "ingest.fetch is not in the config",
  },
  {
    name: "a facts file that is missing",
    group: "facts file",
    apply: (m) => (m.over = { ...m.over, factsPath: "/nonexistent/facts.json" }),
    message: "facts: cannot be read",
  },
  ...FACT_IDS.map(unknownFact),
  {
    name: "FINANCE_SECRETS_DIR not set",
    group: "secrets directory",
    apply: (m) => (m.env.FINANCE_SECRETS_DIR = undefined),
    message: "secrets directory: FINANCE_SECRETS_DIR is not set",
  },
  {
    name: "a missing store path",
    group: "store path",
    apply: removeSecret("store-path"),
    message: 'secret "store-path": file not found',
  },
  {
    name: "a missing store key",
    group: "store key",
    apply: removeSecret("store-key"),
    message: 'secret "store-key": file not found',
  },
  {
    name: "a wrong store key",
    group: "store key",
    apply: (m) =>
      m.secrets.push(({ setup }) => {
        putSecret(setup, "store-key", `${"8".repeat(64)}\n`);
      }),
    message: "store: wrong-key",
  },
  {
    name: "a stop signal before the run",
    group: "stop",
    apply: (m) => (m.over = { ...m.over, stopped: () => true }),
    message: "stopped by a signal before the run",
  },
  {
    name: "a daily limit above the fact",
    group: "limits",
    apply: (m) => m.config.push(syncOf({ max_fetches_per_day: 5 })),
    message: "sync.max_fetches_per_day is above the fact enable_banking.background_fetches_per_day",
  },
  {
    name: "more sync times than the daily limit",
    group: "limits",
    apply: (m) => m.config.push(syncOf({ max_fetches_per_day: 1 })),
    message: "sync.times has 2 times, but the daily limit is 1",
  },
];

/** A command on the changed machine, at 16:05, after both accounts were imported at 06:05. */
async function refusedBy(causes: readonly Cause[]): Promise<{ w: World; ran: Ran }> {
  const w = await world();
  expect((await command(w, at("06:05"))).code).toBe(0);
  const m: Machine = { config: [], facts: [], secrets: [], env: {}, over: {} };
  for (const cause of causes) cause.apply(m);
  configure(w.setup, ...m.config);
  configureFacts(w.setup, (facts) => m.facts.reduce((all, edit) => edit(all), facts));
  for (const edit of m.secrets) edit(w);
  w.markers.push("argmark");
  const ran = await command(w, at("16:05"), { ...m.over, env: { ...w.setup.env, ...m.env } });
  return { w, ran };
}
const messageOf = ({ message }: Cause, w: World): readonly string[] =>
  typeof message === "string" ? [message] : message(w);

describe("IC2 every refusal", () => {
  it.each(CAUSES.map((cause) => [cause.name, cause] as const))(
    "%s: 1, its message only, no request and no changed row",
    async (_name, cause) => {
      const { w, ran } = await refusedBy([cause]);
      const message = messageOf(cause, w);
      expect(message).not.toEqual([]);
      expect(ran).toMatchObject({ code: 1, out: [], err: message, requests: [] });
      expect(rows(w.setup).import_records).toHaveLength(1);
    },
  );

  it("without any cause the same command imports, so the refusals above are due to their cause", async () => {
    const { ran } = await refusedBy([]);
    expect(ran).toMatchObject({ code: 0, out: [done("acc-003"), done("acc-004")] });
  });

  it("a config with two errors gives one line per error, each with the prefix", async () => {
    const { w, ran } = await refusedBy(CAUSES.filter((c) => c.name.includes("not valid")));
    expect(ran.err).toEqual(configIssues(w));
    expect(ran.err.length).toBeGreaterThanOrEqual(2);
  });
});

describe("IC2 with two causes, the first one in the order of § Order of a command is reported", () => {
  it.each(CAUSES.slice(0, -1).map((cause, i) => [cause.name, cause, i] as const))(
    "%s, before each cause that comes after it",
    async (_name, first, i) => {
      const later = CAUSES.slice(i + 1).filter(({ group }) => group !== first.group);
      let pairs = 0;
      for (const second of later) {
        const { w, ran } = await refusedBy([first, second]);
        expect(ran.err, `with ${second.name}`).toEqual(messageOf(first, w));
        pairs += 1;
      }
      // Only the causes of the last group have none after them.
      expect(pairs > 0).toBe(first.group !== "limits");
    },
    30_000,
  );
});

/** Values and units that `loadFacts` accepts and the command must refuse, for every fact of step 4. */
const WRONG_FORMS: Readonly<Record<string, readonly JsonObject[]>> = {
  "enable_banking.api.base_url": [{ value: "http://plain.example" }, { value: "aggregator" }],
  "enable_banking.api.jwt_issuer": [{ value: "two words" }],
  "enable_banking.api.jwt_audience": [{ value: "two words" }],
  "enable_banking.api.jwt_max_lifetime_seconds": [{ value: "0" }, { value: "an hour" }],
  "enable_banking.api.rate_limited_codes": [{ value: "lower" }, { value: "LIMIT_A LIMIT_A" }],
  "enable_banking.api.consent_expired_codes": [{ value: "lower" }, { value: "GONE_A GONE_A" }],
  [DAILY]: [{ value: "0" }, { value: "4", unit: "minutes" }, { value: "4", unit: "text" }],
  [PAUSE]: [{ value: "0" }, { value: "60", unit: "days" }, { value: "60", unit: "text" }],
};

describe("IC2 each of the eight facts", () => {
  /** A command with this facts file, which `loadFacts` must accept. */
  async function withFacts(edit: (facts: JsonObject[]) => JsonObject[]): Promise<Ran> {
    const w = await world();
    configureFacts(w.setup, edit);
    expect(loadFacts(w.setup.factsPath).ok, "loadFacts accepts the file").toBe(true);
    return command(w, at("06:05"));
  }

  it.each(FACT_IDS)("%s left out of the file is unknown", async (id) => {
    const ran = await withFacts((facts) => facts.filter((f) => f.id !== id));
    expect(ran).toMatchObject({ code: 1, err: [`fact ${id}: unknown`] });
  });

  it.each(FACT_IDS)("%s with the value unknown is unknown, whatever its unit", async (id) => {
    for (const unit of ["text", "days", "minutes", "fetches_per_day"]) {
      const ran = await withFacts(factOf(id, { ...UNKNOWN, unit }));
      expect(ran, unit).toMatchObject({ code: 1, err: [`fact ${id}: unknown`] });
    }
  });

  it.each(FACT_IDS)("%s with a value or unit of the wrong form is invalid", async (id) => {
    expect(FACT_IDS).toHaveLength(8);
    const forms = [...(WRONG_FORMS[id] ?? [])];
    if (id.startsWith("enable_banking.api.")) forms.push({ value: "30", unit: "days" });
    expect(forms.length).toBeGreaterThanOrEqual(2);
    for (const over of forms) {
      const ran = await withFacts(factOf(id, over));
      expect(ran, JSON.stringify(over)).toMatchObject({ code: 1, err: [`fact ${id}: invalid`] });
    }
  });

  it("the value 1 is the lowest that is accepted for both facts of § Input of the run", async () => {
    const w = await world({ config: [syncOf({ times: ["06:00"] })] });
    configureFacts(w.setup, (facts) =>
      factOf(DAILY, { value: "1" })(factOf(PAUSE, { value: "1" })(facts)),
    );
    expect((await command(w, at("06:05"))).code).toBe(0);
  });
});

describe("IC3 nothing to import", () => {
  const ONE_ACCOUNT_MORE: Edit = (doc) => {
    const accounts = doc.accounts as JsonObject[];
    accounts.push({ ...accounts[0], id: "acc-002" });
  };
  /** Without a secrets directory, facts or a store. */
  async function bare(...config: readonly Edit[]): Promise<Ran> {
    const w = await world({ consents: [], config });
    const ran = await command(w, at("06:05"), {
      env: { FINANCE_CONFIG: w.setup.configPath },
      factsPath: "/nonexistent/facts.json",
    });
    expect(ran.requests).toEqual([]);
    expect(existsSync(w.setup.storePath), "no store file is made").toBe(false);
    return ran;
  }

  it("accounts only at a bank on another route: no-route for each, and 2", async () => {
    const ran = await bare(withBankA, withoutRoute, ONE_ACCOUNT_MORE);
    expect(ran).toMatchObject({
      code: 2,
      out: [skipped("acc-001", "no-route"), skipped("acc-002", "no-route")],
      err: [],
    });
  });

  it("the same when a bank on the route is configured without an account", async () => {
    const ran = await bare(withBankA, (doc) => {
      doc.accounts = (doc.accounts as JsonObject[]).filter((a) => a.bank === "bank-a");
    });
    expect(ran).toMatchObject({ code: 2, out: [skipped("acc-001", "no-route")], err: [] });
  });

  it("no account at all: one line that says so, and 0", async () => {
    const none: Edit = (doc) => (doc.accounts = []);
    expect(await bare(withBankA, withoutRoute, none)).toMatchObject({
      code: 0,
      out: [NO_ACCOUNT],
      err: [],
    });
    expect(await bare(none)).toMatchObject({ code: 0, out: [NO_ACCOUNT], err: [] });
  });

  it("arguments and the config are still checked first", async () => {
    const w = await world({
      consents: [],
      config: [withBankA, withoutRoute, (doc) => delete (doc.ingest as JsonObject).fetch],
    });
    const err = async (args: readonly string[]) => (await command(w, at("06:05"), { args })).err;
    expect(await err(["x"])).toEqual(["the command takes no arguments"]);
    expect(await err([])).toEqual(["ingest.fetch is not in the config"]);
  });
});
